import mongoose, { type Model, type Types } from "mongoose";
import type { TrashEntryDTO } from "@/types";

// A deleted list or item, kept for LIMITS.TRASH_DAYS so it can be restored.
// Deleting moves the documents here (a snapshot in `data`) and removes the
// originals, so no other query has to learn to skip deleted things. Restoring
// puts the same documents back with the same ids. A TTL index removes
// expired entries; nothing else points at them, so nothing is left behind.

export type TrashKind = "list" | "item";

export interface ITrashEntry {
  kind: TrashKind;
  /** The list's owner: only they may restore or purge a deleted list. */
  owner: Types.ObjectId;
  /** The list the entry belongs to (a deleted list's own id). */
  folder: Types.ObjectId;
  name: string;
  listName: string;
  itemCount: number;
  deletedBy?: Types.ObjectId;
  deletedAt: Date;
  expiresAt: Date;
  /** The raw documents to put back (lib/trash.ts). Never sent to clients. */
  data: unknown;
}

const trashEntrySchema = new mongoose.Schema<ITrashEntry>({
  kind: { type: String, enum: ["list", "item"], required: true },
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  folder: { type: mongoose.Schema.Types.ObjectId, ref: "Folder", required: true },
  name: { type: String, required: true },
  listName: { type: String, required: true },
  itemCount: { type: Number, default: 0 },
  deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  deletedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  data: { type: mongoose.Schema.Types.Mixed, select: false },
});

// Trash page: my deleted lists, and deleted items of lists I can edit.
trashEntrySchema.index({ owner: 1, kind: 1, deletedAt: -1 });
trashEntrySchema.index({ folder: 1, kind: 1, deletedAt: -1 });
// MongoDB deletes each entry once its expiresAt has passed.
trashEntrySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const TrashEntry: Model<ITrashEntry> =
  (mongoose.models.TrashEntry as Model<ITrashEntry> | undefined) ??
  mongoose.model<ITrashEntry>("TrashEntry", trashEntrySchema);

export type TrashEntryDoc = Omit<ITrashEntry, "deletedBy"> & {
  _id: Types.ObjectId;
  deletedBy?: Types.ObjectId | { _id: Types.ObjectId; name: string } | null;
};

/** Populate options that load only the deleter's name (never the email). */
export const DELETED_BY_NAME = { path: "deletedBy", select: "name" } as const;

export function serializeTrashEntry(entry: TrashEntryDoc): TrashEntryDTO {
  const by = entry.deletedBy && "name" in entry.deletedBy ? entry.deletedBy : null;
  return {
    id: String(entry._id),
    kind: entry.kind,
    name: entry.name,
    listId: String(entry.folder),
    listName: entry.listName,
    itemCount: entry.itemCount,
    deletedBy: by ? { id: String(by._id), name: by.name } : null,
    deletedAt: entry.deletedAt,
    expiresAt: entry.expiresAt,
  };
}
