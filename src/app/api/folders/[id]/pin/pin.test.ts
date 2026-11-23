import { describe, it, expect } from "vitest";
import { createUserAndCookie, json, makeRequest, routeCtx, setupTestDb } from "@/test/setup";
import { GET as listFolders, POST as createFolder } from "@/app/api/folders/route";
import { DELETE as deleteFolder } from "@/app/api/folders/[id]/route";
import { DELETE as unpin, PUT as pin } from "@/app/api/folders/[id]/pin/route";
import { POST as shareFolder } from "@/app/api/folders/[id]/shares/route";
import { DELETE as removeShare } from "@/app/api/folders/[id]/shares/[userId]/route";
import { User } from "@/models/User";
import type { FolderDTO, FolderListResponse } from "@/types";

setupTestDb();

type U = Awaited<ReturnType<typeof createUserAndCookie>>;

const newFolder = async (u: U, name: string) =>
  json<FolderDTO>(await createFolder(makeRequest("/api/folders", { method: "POST", body: { name }, cookie: u.cookie })));
const doPin = (u: U, id: string, method: "PUT" | "DELETE" = "PUT") =>
  (method === "PUT" ? pin : unpin)(makeRequest(`/api/folders/${id}/pin`, { method, cookie: u.cookie }), routeCtx({ id }));
const pinnedNames = async (u: U, scope = "mine") => {
  const res = await json<FolderListResponse>(await listFolders(makeRequest(`/api/folders?scope=${scope}`, { cookie: u.cookie })));
  return res.folders.filter((f) => f.pinned).map((f) => f.name);
};

describe("Pin a list", () => {
  it("pins and unpins my own list, and the list says so", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const one = await newFolder(a, "One");
    await newFolder(a, "Two");

    expect(await json(await doPin(a, one.id))).toEqual({ pinned: true });
    expect(await pinnedNames(a)).toEqual(["One"]);
    // Pinning twice keeps one pin.
    await doPin(a, one.id);
    expect((await User.findById(a.user.id).lean())?.pinnedFolders).toHaveLength(1);

    expect(await json(await doPin(a, one.id, "DELETE"))).toEqual({ pinned: false });
    expect(await pinnedNames(a)).toEqual([]);
  });

  it("pins are per user: a view-only member can pin a shared list without pinning it for the owner", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const b = await createUserAndCookie({ email: "b@example.com" });
    const list = await newFolder(a, "Shared");
    await shareFolder(
      makeRequest(`/api/folders/${list.id}/shares`, { method: "POST", body: { email: "b@example.com" }, cookie: a.cookie }),
      routeCtx({ id: list.id })
    );

    expect((await doPin(b, list.id)).status).toBe(200);
    expect(await pinnedNames(b, "shared")).toEqual(["Shared"]);
    expect(await pinnedNames(a)).toEqual([]);

    // Losing access drops the pin.
    await removeShare(
      makeRequest(`/api/folders/${list.id}/shares/${b.user.id}`, { method: "DELETE", cookie: a.cookie }),
      routeCtx({ id: list.id, userId: b.user.id })
    );
    expect((await User.findById(b.user.id).lean())?.pinnedFolders ?? []).toHaveLength(0);
  });

  it("another user can't pin a list they can't see (404), and bad ids are 404", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const c = await createUserAndCookie({ email: "c@example.com" });
    const list = await newFolder(a, "Private");
    expect((await doPin(c, list.id)).status).toBe(404);
    expect((await doPin(c, list.id, "DELETE")).status).toBe(404);
    expect((await doPin(a, "not-an-id")).status).toBe(404);
    expect((await User.findById(c.user.id).lean())?.pinnedFolders ?? []).toHaveLength(0);
  });

  it("needs login", async () => {
    const res = await pin(makeRequest("/api/folders/abc/pin", { method: "PUT" }), routeCtx({ id: "abc" }));
    expect(res.status).toBe(401);
  });

  it("deleting a list removes it from everyone's pins", async () => {
    const a = await createUserAndCookie({ email: "a@example.com" });
    const list = await newFolder(a, "Gone");
    await doPin(a, list.id);
    await deleteFolder(makeRequest(`/api/folders/${list.id}`, { method: "DELETE", cookie: a.cookie }), routeCtx({ id: list.id }));
    expect((await User.findById(a.user.id).lean())?.pinnedFolders ?? []).toHaveLength(0);
  });
});
