import { describe, it, expect } from "vitest";
import { createUserAndCookie, json, makeRequest, routeCtx, setupTestDb } from "@/test/setup";
import { POST as createFolder } from "@/app/api/folders/route";
import { POST as createItem } from "@/app/api/folders/[id]/items/route";
import { POST as renameGroup } from "@/app/api/folders/[id]/groups/rename/route";
import { GET as getPins, POST as setPin } from "@/app/api/folders/[id]/pins/route";
import { POST as shareFolder } from "@/app/api/folders/[id]/shares/route";
import { DELETE as removeShare } from "@/app/api/folders/[id]/shares/[userId]/route";
import { LIMITS } from "@/lib/limits";
import { ListPin } from "@/models/ListPin";
import type { FolderDTO, ItemDTO, ListPinsResponse } from "@/types";

setupTestDb();

type U = Awaited<ReturnType<typeof createUserAndCookie>>;

const newFolder = async (u: U, name: string) =>
  json<FolderDTO>(await createFolder(makeRequest("/api/folders", { method: "POST", body: { name }, cookie: u.cookie })));
const newItem = async (u: U, id: string, body: Record<string, unknown>) =>
  json<ItemDTO>(await createItem(makeRequest(`/api/folders/${id}/items`, { method: "POST", body, cookie: u.cookie }), routeCtx({ id })));
const pin = (u: U, id: string, body: unknown) =>
  setPin(makeRequest(`/api/folders/${id}/pins`, { method: "POST", body, cookie: u.cookie }), routeCtx({ id }));
const pinsOf = async (u: U, id: string) =>
  json<ListPinsResponse>(await getPins(makeRequest(`/api/folders/${id}/pins`, { cookie: u.cookie }), routeCtx({ id })));

describe("Pins inside a list", () => {
  it("pins and unpins items and groups for me", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const list = await newFolder(a, "Market");
    const milk = await newItem(a, list.id, { name: "Milk", group: "Dairy" });

    expect(await json(await pin(a, list.id, { item: milk.id, pinned: true }))).toEqual({ items: [milk.id], groups: [] });
    expect(await json(await pin(a, list.id, { group: "Dairy", pinned: true }))).toEqual({ items: [milk.id], groups: ["Dairy"] });
    // Twice = still one pin.
    await pin(a, list.id, { group: "Dairy", pinned: true });
    expect(await ListPin.countDocuments()).toBe(2);

    await pin(a, list.id, { item: milk.id, pinned: false });
    expect(await pinsOf(a, list.id)).toEqual({ items: [], groups: ["Dairy"] });
  });

  it("pins are per user: a view-only member can pin without it showing for the owner", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const b = await createUserAndCookie({ email: "b@example.com" });
    const list = await newFolder(a, "Shared");
    const milk = await newItem(a, list.id, { name: "Milk" });
    await shareFolder(
      makeRequest(`/api/folders/${list.id}/shares`, { method: "POST", body: { email: "b@example.com" }, cookie: a.cookie }),
      routeCtx({ id: list.id })
    );

    expect((await pin(b, list.id, { item: milk.id, pinned: true })).status).toBe(200);
    expect(await pinsOf(b, list.id)).toEqual({ items: [milk.id], groups: [] });
    expect(await pinsOf(a, list.id)).toEqual({ items: [], groups: [] });

    // Losing access drops their pins in that list.
    await removeShare(
      makeRequest(`/api/folders/${list.id}/shares/${b.user.id}`, { method: "DELETE", cookie: a.cookie }),
      routeCtx({ id: list.id, userId: b.user.id })
    );
    expect(await ListPin.countDocuments({ user: b.user.id })).toBe(0);
  });

  it("another user can't read or set pins of a list they can't see (404)", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const c = await createUserAndCookie({ email: "c@example.com" });
    const list = await newFolder(a, "Private");
    const milk = await newItem(a, list.id, { name: "Milk" });
    expect((await getPins(makeRequest(`/api/folders/${list.id}/pins`, { cookie: c.cookie }), routeCtx({ id: list.id }))).status).toBe(404);
    expect((await pin(c, list.id, { item: milk.id, pinned: true })).status).toBe(404);
    expect(await ListPin.countDocuments()).toBe(0);
  });

  it("only pins items and groups that are in this list, and checks the body", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const one = await newFolder(a, "One");
    const two = await newFolder(a, "Two");
    const other = await newItem(a, two.id, { name: "Elsewhere", group: "G" });
    expect((await pin(a, one.id, { item: other.id, pinned: true })).status).toBe(404);
    expect((await pin(a, one.id, { group: "G", pinned: true })).status).toBe(404);
    expect((await pin(a, one.id, { item: { $gt: "" }, pinned: true })).status).toBe(400);
    expect((await pin(a, one.id, { pinned: true })).status).toBe(400);
    expect((await pin(a, one.id, "not json")).status).toBe(400);
  });

  it("caps pins per list", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const list = await newFolder(a, "Big");
    const item = await newItem(a, list.id, { name: "Last" });
    await ListPin.insertMany(
      Array.from({ length: LIMITS.LIST_PINS_PER_LIST }, (_, i) => ({ user: a.user.id, folder: list.id, kind: "group", key: `g${i}` }))
    );
    expect((await pin(a, list.id, { item: item.id, pinned: true })).status).toBe(400);
  });

  it("a group pin follows a rename, and goes when the group is ungrouped", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const list = await newFolder(a, "Market");
    await newItem(a, list.id, { name: "Milk", group: "Dairy" });
    await pin(a, list.id, { group: "Dairy", pinned: true });
    const rename = (from: string, to: string | null) =>
      renameGroup(
        makeRequest(`/api/folders/${list.id}/groups/rename`, { method: "POST", body: { from, to }, cookie: a.cookie }),
        routeCtx({ id: list.id })
      );

    await rename("Dairy", "Milk things");
    expect(await pinsOf(a, list.id)).toEqual({ items: [], groups: ["Milk things"] });
    await rename("Milk things", null);
    expect(await pinsOf(a, list.id)).toEqual({ items: [], groups: [] });
  });

  it("needs login", async () => {
    const id = "652f1c2b9d3e4a0012345678";
    expect((await getPins(makeRequest(`/api/folders/${id}/pins`), routeCtx({ id }))).status).toBe(401);
    expect((await setPin(makeRequest(`/api/folders/${id}/pins`, { method: "POST", body: {} }), routeCtx({ id }))).status).toBe(401);
  });
});
