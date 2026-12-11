import { describe, it, expect } from "vitest";
import { createUserAndCookie, json, makeRequest, routeCtx, setupTestDb } from "@/test/setup";
import { POST as createFolder } from "@/app/api/folders/route";
import { DELETE as deleteFolder } from "@/app/api/folders/[id]/route";
import { GET as listItems, POST as createItem } from "@/app/api/folders/[id]/items/route";
import { DELETE as deleteItem } from "@/app/api/folders/[id]/items/[itemId]/route";
import { PUT as pinList } from "@/app/api/folders/[id]/pin/route";
import { POST as pinInList } from "@/app/api/folders/[id]/pins/route";
import { POST as shareFolder } from "@/app/api/folders/[id]/shares/route";
import { GET as listTrash, DELETE as emptyTrash } from "@/app/api/trash/route";
import { DELETE as purgeEntry } from "@/app/api/trash/[id]/route";
import { POST as restoreEntry } from "@/app/api/trash/[id]/restore/route";
import { Folder } from "@/models/Folder";
import { Item } from "@/models/Item";
import { ListPin } from "@/models/ListPin";
import { Share } from "@/models/Share";
import { TrashEntry } from "@/models/TrashEntry";
import { User } from "@/models/User";
import type { FolderDTO, ItemDTO, ItemListResponse, TrashListResponse, TrashRestoreResponse } from "@/types";

setupTestDb();

/** The one entry expected, failing clearly when there is none. */
function only<T>(list: T[]): T {
  expect(list).toHaveLength(1);
  const [first] = list;
  if (first === undefined) throw new Error("expected one entry");
  return first;
}

type U = Awaited<ReturnType<typeof createUserAndCookie>>;

const newFolder = async (u: U, name: string) =>
  json<FolderDTO>(await createFolder(makeRequest("/api/folders", { method: "POST", body: { name }, cookie: u.cookie })));
const newItem = async (u: U, folderId: string, body: Record<string, unknown>) =>
  json<ItemDTO>(
    await createItem(makeRequest(`/api/folders/${folderId}/items`, { method: "POST", body, cookie: u.cookie }), routeCtx({ id: folderId }))
  );
const removeItem = (u: U, id: string, itemId: string) =>
  deleteItem(makeRequest(`/api/folders/${id}/items/${itemId}`, { method: "DELETE", cookie: u.cookie }), routeCtx({ id, itemId }));
const removeFolder = (u: U, id: string) =>
  deleteFolder(makeRequest(`/api/folders/${id}`, { method: "DELETE", cookie: u.cookie }), routeCtx({ id }));
const trash = async (u: U, query = "") =>
  (await json<TrashListResponse>(await listTrash(makeRequest(`/api/trash${query}`, { cookie: u.cookie })))).entries;
const restore = (u: U, id: string) =>
  restoreEntry(makeRequest(`/api/trash/${id}/restore`, { method: "POST", cookie: u.cookie }), routeCtx({ id }));
const purge = (u: U, id: string) => purgeEntry(makeRequest(`/api/trash/${id}`, { method: "DELETE", cookie: u.cookie }), routeCtx({ id }));
const itemNames = async (u: U, id: string) =>
  (await json<ItemListResponse>(await listItems(makeRequest(`/api/folders/${id}/items`, { cookie: u.cookie }), routeCtx({ id })))).items
    .map((i) => i.name)
    .sort();
const share = (owner: U, id: string, email: string, canEdit: boolean) =>
  shareFolder(
    makeRequest(`/api/folders/${id}/shares`, { method: "POST", body: { email, canCheck: true, canEdit }, cookie: owner.cookie }),
    routeCtx({ id })
  );

describe("Trash", () => {
  it("needs login", async () => {
    expect((await listTrash(makeRequest("/api/trash"))).status).toBe(401);
    expect((await emptyTrash(makeRequest("/api/trash", { method: "DELETE" }))).status).toBe(401);
    const id = "652f1c2b9d3e4a0012345678";
    expect((await restoreEntry(makeRequest(`/api/trash/${id}/restore`, { method: "POST" }), routeCtx({ id }))).status).toBe(401);
    expect((await purgeEntry(makeRequest(`/api/trash/${id}`, { method: "DELETE" }), routeCtx({ id }))).status).toBe(401);
  });

  it("a deleted item goes to Trash and comes back as it was (same id, pins too)", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const list = await newFolder(a, "Market");
    const milk = await newItem(a, list.id, { name: "Milk", price: 60, group: "Dairy" });
    await newItem(a, list.id, { name: "Bread" });
    await pinInList(
      makeRequest(`/api/folders/${list.id}/pins`, { method: "POST", body: { item: milk.id, pinned: true }, cookie: a.cookie }),
      routeCtx({ id: list.id })
    );

    expect((await removeItem(a, list.id, milk.id)).status).toBe(204);
    expect(await itemNames(a, list.id)).toEqual(["Bread"]);
    expect(await ListPin.countDocuments()).toBe(0);

    const entries = await trash(a);
    const entry = only(entries);
    expect(entries).toEqual([
      expect.objectContaining({ kind: "item", name: "Milk", listId: list.id, listName: "Market", itemCount: 1, deletedBy: { id: a.user.id, name: "Test User" } }),
    ]);
    // Internals stay on the server.
    expect(entry).not.toHaveProperty("data");
    expect(entry).not.toHaveProperty("owner");

    const res = await restore(a, entry.id);
    expect(res.status).toBe(200);
    expect(await json<TrashRestoreResponse>(res)).toEqual({ kind: "item", listId: list.id });
    const back = await Item.findById(milk.id).lean();
    expect(back).toMatchObject({ name: "Milk", price: 60, group: "Dairy" });
    expect(await ListPin.countDocuments({ key: milk.id })).toBe(1);
    expect(await trash(a)).toEqual([]);
  });

  it("restoring an item whose name is taken again is a 409 and keeps it in Trash", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const list = await newFolder(a, "Market");
    const milk = await newItem(a, list.id, { name: "Milk" });
    await removeItem(a, list.id, milk.id);
    await newItem(a, list.id, { name: "milk" });
    const entry = only(await trash(a));
    expect((await restore(a, entry.id)).status).toBe(409);
    expect(await trash(a)).toHaveLength(1);
  });

  it("a deleted list takes its items, people, chat and pins along, and gets them all back", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const b = await createUserAndCookie({ email: "b@example.com", name: "Bee" });
    const list = await newFolder(a, "Trip");
    await newItem(a, list.id, { name: "Tent" });
    await newItem(a, list.id, { name: "Rope" });
    await share(a, list.id, "b@example.com", true);
    await pinList(makeRequest(`/api/folders/${list.id}/pin`, { method: "PUT", cookie: b.cookie }), routeCtx({ id: list.id }));

    expect((await removeFolder(a, list.id)).status).toBe(204);
    expect(await Folder.countDocuments()).toBe(0);
    expect(await Item.countDocuments()).toBe(0);
    expect(await Share.countDocuments()).toBe(0);
    expect((await User.findById(b.user.id).lean())?.pinnedFolders ?? []).toHaveLength(0);

    // Only the owner sees (and can restore) a deleted list.
    const entry = only(await trash(a));
    expect(entry).toMatchObject({ kind: "list", name: "Trip", itemCount: 2 });
    expect(await trash(b)).toEqual([]);
    expect((await restore(b, entry.id)).status).toBe(404);
    expect((await purge(b, entry.id)).status).toBe(404);

    expect((await restore(a, entry.id)).status).toBe(200);
    expect(await itemNames(a, list.id)).toEqual(["Rope", "Tent"]);
    expect(await Share.countDocuments({ folder: list.id, sharedWith: b.user.id })).toBe(1);
    expect((await User.findById(b.user.id).lean())?.pinnedFolders?.map(String)).toEqual([list.id]);
    expect(await TrashEntry.countDocuments()).toBe(0);
  });

  it("restoring a list whose name is taken again is a 409", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const list = await newFolder(a, "Trip");
    await removeFolder(a, list.id);
    await newFolder(a, "trip");
    const entry = only(await trash(a));
    const res = await restore(a, entry.id);
    expect(res.status).toBe(409);
    expect(await Folder.countDocuments()).toBe(1);
  });

  it("items deleted from a shared list: editors see and restore them, view-only members and strangers don't", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const editor = await createUserAndCookie({ email: "e@example.com" });
    const viewer = await createUserAndCookie({ email: "v@example.com" });
    const stranger = await createUserAndCookie({ email: "s@example.com" });
    const list = await newFolder(a, "Shared");
    await share(a, list.id, "e@example.com", true);
    await share(a, list.id, "v@example.com", false);
    const milk = await newItem(a, list.id, { name: "Milk" });
    expect((await removeItem(editor, list.id, milk.id)).status).toBe(204);

    const entry = only(await trash(a));
    expect(entry.deletedBy?.id).toBe(editor.user.id);
    expect(await trash(editor)).toHaveLength(1);
    expect(await trash(viewer)).toEqual([]);
    expect(await trash(stranger)).toEqual([]);
    expect((await restore(viewer, entry.id)).status).toBe(404);
    expect((await purge(stranger, entry.id)).status).toBe(404);

    expect((await restore(editor, entry.id)).status).toBe(200);
    expect(await itemNames(a, list.id)).toEqual(["Milk"]);
  });

  it("items of a list in Trash stay hidden until the list is back; deleting the list for good drops them too", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const list = await newFolder(a, "Market");
    const milk = await newItem(a, list.id, { name: "Milk" });
    await removeItem(a, list.id, milk.id);
    await removeFolder(a, list.id);

    const entries = await trash(a);
    expect(entries.map((e) => e.kind)).toEqual(["list"]);
    expect((await purge(a, only(entries).id)).status).toBe(204);
    expect(await TrashEntry.countDocuments()).toBe(0);
  });

  it("?list= narrows to one list; Empty trash deletes only what I can see", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const b = await createUserAndCookie({ email: "b@example.com" });
    const one = await newFolder(a, "One");
    const two = await newFolder(a, "Two");
    await removeItem(a, one.id, (await newItem(a, one.id, { name: "X" })).id);
    await removeItem(a, two.id, (await newItem(a, two.id, { name: "Y" })).id);
    const bList = await newFolder(b, "B's");
    await removeItem(b, bList.id, (await newItem(b, bList.id, { name: "Z" })).id);

    expect((await trash(a, `?list=${one.id}`)).map((e) => e.name)).toEqual(["X"]);
    expect((await listTrash(makeRequest("/api/trash?list=nope", { cookie: a.cookie }))).status).toBe(400);

    const res = await emptyTrash(makeRequest("/api/trash", { method: "DELETE", cookie: a.cookie }));
    expect(await json(res)).toEqual({ deleted: 2 });
    expect(await trash(a)).toEqual([]);
    expect((await trash(b)).map((e) => e.name)).toEqual(["Z"]);
  });

  it("expired entries are not shown or restorable, and bad ids are 404", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const list = await newFolder(a, "Market");
    await removeItem(a, list.id, (await newItem(a, list.id, { name: "Old" })).id);
    const entry = only(await trash(a));
    await TrashEntry.updateOne({ _id: entry.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await trash(a)).toEqual([]);
    expect((await restore(a, entry.id)).status).toBe(404);
    expect((await restore(a, "not-an-id")).status).toBe(404);
    expect((await purge(a, "not-an-id")).status).toBe(404);
  });
});
