import { describe, it, expect } from "vitest";
import { createUserAndCookie, json, makeRequest, routeCtx, setupTestDb } from "@/test/setup";
import { GET as listFolders, POST as createFolder } from "@/app/api/folders/route";
import { GET as getFolder, PATCH as patchFolder } from "@/app/api/folders/[id]/route";
import { POST as shareFolder } from "@/app/api/folders/[id]/shares/route";
import { POST as setLink } from "@/app/api/folders/[id]/share-link/route";
import { GET as viewShare } from "@/app/api/share/[token]/route";
import type { FolderDTO, FolderListResponse, PublicShareResponse, ShareLinkResponse } from "@/types";

// A list's background and font: only the owner sets them, everyone who sees the list gets them.

setupTestDb();

type U = Awaited<ReturnType<typeof createUserAndCookie>>;

const newFolder = async (u: U, name: string) =>
  json<FolderDTO>(await createFolder(makeRequest("/api/folders", { method: "POST", body: { name }, cookie: u.cookie })));
const patch = (u: U, id: string, body: unknown) =>
  patchFolder(makeRequest(`/api/folders/${id}`, { method: "PATCH", body, cookie: u.cookie }), routeCtx({ id }));

async function setup() {
  const a = await createUserAndCookie({ name: "Asha", email: "a@example.com" });
  const b = await createUserAndCookie({ name: "Bunty", email: "b@example.com" });
  const folder = await newFolder(a, "Portfolio");
  // b may even edit items: styling is still the owner's alone.
  await shareFolder(
    makeRequest(`/api/folders/${folder.id}/shares`, { method: "POST", body: { email: "b@example.com", canEdit: true }, cookie: a.cookie }),
    routeCtx({ id: folder.id })
  );
  return { a, b, folder };
}

describe("List style", () => {
  it("new lists use the defaults", async () => {
    const { folder } = await setup();
    expect(folder).toMatchObject({ background: "default", font: "default" });
  });

  it("the owner sets background and font; shared members and the home cards see them", async () => {
    const { a, b, folder } = await setup();
    const res = await patch(a, folder.id, { background: "ocean", font: "handwritten" });
    expect(res.status).toBe(200);
    expect(await json<FolderDTO>(res)).toMatchObject({ background: "ocean", font: "handwritten", name: "Portfolio" });

    const seenByB = await json<FolderDTO>(await getFolder(makeRequest(`/api/folders/${folder.id}`, { cookie: b.cookie }), routeCtx({ id: folder.id })));
    expect(seenByB).toMatchObject({ background: "ocean", font: "handwritten" });
    const cards = await json<FolderListResponse>(await listFolders(makeRequest("/api/folders?scope=shared", { cookie: b.cookie })));
    expect(cards.folders[0]).toMatchObject({ background: "ocean", font: "handwritten" });

    // One at a time keeps the other.
    expect(await json<FolderDTO>(await patch(a, folder.id, { font: "serif" }))).toMatchObject({ background: "ocean", font: "serif" });
  });

  it("a shared member (even with edit rights) can't change the style", async () => {
    const { b, folder } = await setup();
    expect((await patch(b, folder.id, { background: "rose" })).status).toBe(403);
  });

  it("another user can't style a list they can't see", async () => {
    const { folder } = await setup();
    const c = await createUserAndCookie({ email: "c@example.com" });
    expect((await patch(c, folder.id, { font: "mono" })).status).toBe(404);
  });

  it("rejects unknown values and bad types", async () => {
    const { a, folder } = await setup();
    for (const body of [{ background: "neon" }, { font: "comic" }, { background: { $ne: "x" } }, { font: 3 }]) {
      expect((await patch(a, folder.id, body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it("the public share link shows the style too", async () => {
    const { a, folder } = await setup();
    await patch(a, folder.id, { background: "forest", font: "elegant" });
    const link = await json<ShareLinkResponse>(
      await setLink(makeRequest(`/api/folders/${folder.id}/share-link`, { method: "POST", body: {}, cookie: a.cookie }), routeCtx({ id: folder.id }))
    );
    const token = link.link?.url.split("/share/")[1] ?? "";
    const view = await json<PublicShareResponse>(await viewShare(makeRequest(`/api/share/${token}`), routeCtx({ token })));
    expect(view.list).toEqual({ name: "Portfolio", status: "active", background: "forest", font: "elegant" });
  });
});
