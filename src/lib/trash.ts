import mongoose, { type Types } from "mongoose";
import { getFolderAccess, sharedWithUser } from "@/lib/access";
import { folderExistsMessage, folderNameTaken, itemExistsMessage, itemNameTaken } from "@/lib/duplicates";
import { existingGroupName } from "@/lib/items";
import { LIMITS } from "@/lib/limits";
import { EVENTS } from "@/lib/channels";
import { folderAudience, publishFolderAccess, publishFolderEvent, publishFolderProgress } from "@/lib/realtime";
import { ChatMessage } from "@/models/ChatMessage";
import { Folder, type FolderDoc } from "@/models/Folder";
import { DONE_BY_NAME, Item, serializeItem, type ItemDoc } from "@/models/Item";
import { ListPin } from "@/models/ListPin";
import { Reminder } from "@/models/Reminder";
import { Share } from "@/models/Share";
import { ShareLink } from "@/models/ShareLink";
import { TrashEntry, type ITrashEntry } from "@/models/TrashEntry";
import { User } from "@/models/User";
import type { TrashRestoreResponse } from "@/types";

// Trash: deleting a list or an item moves it into a TrashEntry instead of
// erasing it. Raw documents are read and written through the driver
// (`Model.collection`) so every field, including select:false ones, ids and
// timestamps, comes back exactly as it was.
//
// A deleted list takes along its items, shares, share link, chat and
// everyone's pins, so nothing points at a list that isn't there (and the
// TTL index can drop an expired entry without leaving orphans). Reminders
// are not kept: a restored list could fire one that is long past.

type Doc = mongoose.mongo.Document;
type Id = string | Types.ObjectId;

interface ListSnapshot {
  folder: Doc;
  items: Doc[];
  shares: Doc[];
  shareLinks: Doc[];
  chat: Doc[];
  pins: Doc[];
  /** Users who had the list pinned on their home page. */
  pinnedBy: Types.ObjectId[];
}

interface ItemSnapshot {
  item: Doc;
  pins: Doc[];
}

const expiry = (now: Date) => new Date(now.getTime() + LIMITS.TRASH_DAYS * 24 * 60 * 60 * 1000);

/** Moves a list and everything in it into Trash. */
export async function trashFolder(folder: FolderDoc, deletedBy: string, now = new Date()): Promise<void> {
  const byFolder = { folder: folder._id };
  const [raw, items, shares, shareLinks, chat, pins, pinnedBy] = await Promise.all([
    Folder.collection.findOne({ _id: folder._id }),
    Item.collection.find(byFolder).toArray(),
    Share.collection.find(byFolder).toArray(),
    ShareLink.collection.find(byFolder).toArray(),
    ChatMessage.collection.find(byFolder).toArray(),
    ListPin.collection.find(byFolder).toArray(),
    User.find({ pinnedFolders: folder._id }).select("_id").lean(),
  ]);
  if (!raw) return;
  const data: ListSnapshot = { folder: raw, items, shares, shareLinks, chat, pins, pinnedBy: pinnedBy.map((u) => u._id) };
  // Saved first: if a delete below fails, the list is still whole somewhere.
  await TrashEntry.create({
    kind: "list",
    owner: folder.owner,
    folder: folder._id,
    name: folder.name,
    listName: folder.name,
    itemCount: items.length,
    deletedBy: new mongoose.Types.ObjectId(deletedBy),
    deletedAt: now,
    expiresAt: expiry(now),
    data,
  });
  await Promise.all([
    Item.deleteMany(byFolder),
    Share.deleteMany(byFolder),
    ShareLink.deleteMany(byFolder),
    ChatMessage.deleteMany(byFolder),
    ListPin.deleteMany(byFolder),
    Reminder.deleteMany(byFolder),
    // Pins point at the folder from users' rows; drop them so they don't count towards anyone's cap.
    User.updateMany({ pinnedFolders: folder._id }, { $pull: { pinnedFolders: folder._id } }),
  ]);
  await Folder.deleteOne({ _id: folder._id });
}

/** Moves one item into Trash. False if the folder has no such item. */
export async function trashItem(folder: FolderDoc, itemId: string, deletedBy: string, now = new Date()): Promise<boolean> {
  if (!mongoose.isValidObjectId(itemId)) return false;
  const _id = new mongoose.Types.ObjectId(itemId);
  // Filtering by folder too means an item from another folder is simply "not found".
  const item = await Item.collection.findOne({ _id, folder: folder._id });
  if (!item) return false;
  const pinFilter = { folder: folder._id, kind: "item" as const, key: itemId };
  const pins = await ListPin.collection.find(pinFilter).toArray();
  const data: ItemSnapshot = { item, pins };
  const entry = await TrashEntry.create({
    kind: "item",
    owner: folder.owner,
    folder: folder._id,
    name: typeof item.name === "string" ? item.name : "Item",
    listName: folder.name,
    itemCount: 1,
    deletedBy: new mongoose.Types.ObjectId(deletedBy),
    deletedAt: now,
    expiresAt: expiry(now),
    data,
  });
  const { deletedCount } = await Item.deleteOne({ _id, folder: folder._id });
  // Someone else deleted it a moment ago: theirs is the entry that counts.
  if (deletedCount === 0) {
    await TrashEntry.deleteOne({ _id: entry._id });
    return false;
  }
  await ListPin.deleteMany(pinFilter);
  return true;
}

/**
 * Filter for every Trash entry `userId` may see: their own deleted lists,
 * and deleted items of lists they can edit right now (items of a list that
 * is itself in Trash stay hidden until it comes back).
 */
export async function visibleTrashFilter(userId: string, now = new Date()) {
  const [owned, shared] = await Promise.all([
    Folder.find({ owner: userId }).select("_id").lean(),
    sharedWithUser(userId),
  ]);
  const editable = [
    ...owned.map((f) => f._id),
    ...[...shared].filter(([, p]) => p.canEdit).map(([id]) => new mongoose.Types.ObjectId(id)),
  ];
  return {
    // The TTL monitor runs about once a minute: hide what is already past its time.
    expiresAt: { $gt: now },
    $or: [
      { kind: "list" as const, owner: new mongoose.Types.ObjectId(userId) },
      { kind: "item" as const, folder: { $in: editable } },
    ],
  };
}

/** True if `userId` may restore or purge this entry (same rule as the Trash list). */
export async function canHandleEntry(userId: string, entry: Pick<ITrashEntry, "kind" | "owner" | "folder">): Promise<boolean> {
  if (entry.kind === "list") return String(entry.owner) === userId;
  const access = await getFolderAccess(userId, entry.folder);
  return access?.canEdit === true;
}

/** Deletes entries for good. A deleted list's own item entries go with it (they could never come back). */
export async function purgeEntries(
  entries: (Pick<ITrashEntry, "kind" | "folder"> & { _id: Types.ObjectId })[]
): Promise<number> {
  if (entries.length === 0) return 0;
  const lists = entries.filter((e) => e.kind === "list").map((e) => e.folder);
  const { deletedCount } = await TrashEntry.deleteMany({ _id: { $in: entries.map((e) => e._id) } });
  if (lists.length > 0) await TrashEntry.deleteMany({ kind: "item", folder: { $in: lists } });
  return deletedCount;
}

/* ---------- restore ---------- */

export type RestoreResult = { ok: true; value: TrashRestoreResponse } | { ok: false; status: number; error: string };

const refuse = (status: number, error: string): RestoreResult => ({ ok: false, status, error });

/** The stored snapshot, read back from our own DB (a trust boundary, so its shape is checked). */
function docs(v: unknown): Doc[] {
  return Array.isArray(v) ? v.filter((d): d is Doc => d !== null && typeof d === "object") : [];
}
function isDoc(v: unknown): v is Doc {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** Duplicate-key errors only: that document is already back, which is fine. */
function onlyDuplicates(err: unknown): boolean {
  if (err instanceof mongoose.mongo.MongoBulkWriteError) {
    const errors = Array.isArray(err.writeErrors) ? err.writeErrors : [err.writeErrors];
    return errors.every((e) => e.code === 11000);
  }
  return err instanceof mongoose.mongo.MongoServerError && err.code === 11000;
}

async function putBack(collection: mongoose.Collection, list: Doc[]): Promise<void> {
  if (list.length === 0) return;
  try {
    await collection.insertMany(list, { ordered: false });
  } catch (err) {
    if (!onlyDuplicates(err)) throw err;
  }
}

/** Puts a deleted list back (owner only, checked by the caller), with its items, people, link, chat and pins. */
export async function restoreList(entryId: Types.ObjectId): Promise<RestoreResult> {
  const entry = await TrashEntry.findById(entryId).select("+data").lean();
  if (!entry || entry.kind !== "list") return refuse(404, "Not found in Trash");
  const data = isDoc(entry.data) ? entry.data : null;
  if (!data || !isDoc(data.folder)) return refuse(500, "This list can't be restored");

  if ((await Folder.countDocuments({ owner: entry.owner })) >= LIMITS.FOLDERS_PER_USER) {
    return refuse(400, `You can have at most ${LIMITS.FOLDERS_PER_USER} lists`);
  }
  if (await folderNameTaken(entry.owner, entry.name)) {
    return refuse(409, `${folderExistsMessage(entry.name)}. Rename that one first.`);
  }

  // Fresh updatedAt: the restored list shows at the top of the home page.
  await putBack(Folder.collection, [{ ...data.folder, updatedAt: new Date() }]);
  await Promise.all([
    putBack(Item.collection, docs(data.items)),
    putBack(Share.collection, docs(data.shares)),
    putBack(ShareLink.collection, docs(data.shareLinks)),
    putBack(ChatMessage.collection, docs(data.chat)),
    putBack(ListPin.collection, docs(data.pins)),
  ]);
  const pinnedBy = Array.isArray(data.pinnedBy) ? data.pinnedBy.filter((id): id is Id => mongoose.isValidObjectId(id)) : [];
  if (pinnedBy.length > 0) {
    // Same cap as pinning by hand: a full pin list just doesn't get this one back.
    await User.updateMany(
      { _id: { $in: pinnedBy }, [`pinnedFolders.${LIMITS.PINS_PER_USER - 1}`]: { $exists: false } },
      { $addToSet: { pinnedFolders: entry.folder } }
    );
  }
  await TrashEntry.deleteOne({ _id: entry._id });

  // Everyone who has it again: their home pages reload.
  const listId = String(entry.folder);
  const audience = await folderAudience(entry.folder);
  await Promise.all(audience.map((id) => publishFolderAccess(id, listId)));
  return { ok: true, value: { kind: "list", listId } };
}

/** Puts a deleted item back into its list (canEdit, checked by the caller). */
export async function restoreItem(entryId: Types.ObjectId, socketId?: string): Promise<RestoreResult> {
  const entry = await TrashEntry.findById(entryId).select("+data").lean();
  if (!entry || entry.kind !== "item") return refuse(404, "Not found in Trash");
  const data = isDoc(entry.data) ? entry.data : null;
  const item = data && isDoc(data.item) ? data.item : null;
  if (!data || !item) return refuse(500, "This item can't be restored");

  if ((await Item.countDocuments({ folder: entry.folder })) >= LIMITS.ITEMS_PER_FOLDER) {
    return refuse(400, `A list can have at most ${LIMITS.ITEMS_PER_FOLDER} items`);
  }
  if (await itemNameTaken(entry.folder, entry.name)) return refuse(409, itemExistsMessage(entry.name));

  // Its group may have been renamed in another case since: join that spelling instead of splitting it.
  const group = typeof item.group === "string" && item.group ? await existingGroupName(entry.folder, item.group) : undefined;
  await putBack(Item.collection, [{ ...item, ...(group && { group }), updatedAt: new Date() }]);
  await putBack(ListPin.collection, docs(data.pins));
  await TrashEntry.deleteOne({ _id: entry._id });

  const listId = String(entry.folder);
  const restored = await Item.findOne({ _id: item._id, folder: entry.folder }).populate(DONE_BY_NAME).lean<ItemDoc>();
  if (restored) {
    await publishFolderEvent(listId, EVENTS.itemCreated, { item: serializeItem(restored) }, socketId);
    await publishFolderProgress(entry.folder);
  }
  return { ok: true, value: { kind: "item", listId } };
}
