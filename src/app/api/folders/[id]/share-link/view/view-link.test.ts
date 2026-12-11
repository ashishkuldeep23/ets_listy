import { describe, it, expect } from "vitest";
import { createUserAndCookie, json, makeRequest, routeCtx, setupTestDb } from "@/test/setup";
import { POST as createFolder } from "@/app/api/folders/route";
import { GET as getFolder } from "@/app/api/folders/[id]/route";
import { POST as createItem } from "@/app/api/folders/[id]/items/route";
import { POST as setLink } from "@/app/api/folders/[id]/share-link/route";
import { POST as resetLink } from "@/app/api/folders/[id]/share-link/reset/route";
import { POST as viewLink } from "@/app/api/folders/[id]/share-link/view/route";
import { POST as shareByEmail } from "@/app/api/folders/[id]/shares/route";
import { GET as viewShare } from "@/app/api/share/[token]/route";
import { POST as acceptLink } from "@/app/api/share/[token]/accept/route";
import { POST as guestToggle } from "@/app/api/share/[token]/items/[itemId]/toggle/route";
import { ShareLink } from "@/models/ShareLink";
import type { FolderDTO, FolderDetailDTO, ItemDTO, PublicShareResponse, ShareLinkResponse, ViewLinkResponse } from "@/types";

// The view-only link any member can pass on: always view-only, and the owner's switch / reset still rule it.

setupTestDb();

type U = Awaited<ReturnType<typeof createUserAndCookie>>;

async function setup() {
  const a = await createUserAndCookie({ name: "Asha", email: "a@example.com" });
  const b = await createUserAndCookie({ name: "Bunty", email: "b@example.com" });
  const c = await createUserAndCookie({ name: "Chand", email: "c@example.com" });
  const folder = await json<FolderDTO>(
    await createFolder(makeRequest("/api/folders", { method: "POST", body: { name: "Market" }, cookie: a.cookie }))
  );
  // Bunty joins by invite, with tick rights.
  await shareByEmail(
    makeRequest(`/api/folders/${folder.id}/shares`, {
      method: "POST",
      body: { email: "b@example.com", canCheck: true, canEdit: false },
      cookie: a.cookie,
    }),
    routeCtx({ id: folder.id })
  );
  return { a, b, c, folder };
}

const view = (u: U | null, folderId: string) =>
  viewLink(makeRequest(`/api/folders/${folderId}/share-link/view`, { method: "POST", cookie: u?.cookie }), routeCtx({ id: folderId }));
const ownerLink = (u: U, folderId: string, body?: unknown) =>
  setLink(makeRequest(`/api/folders/${folderId}/share-link`, { method: "POST", body, cookie: u.cookie }), routeCtx({ id: folderId }));
const tokenOf = (url: string) => url.split("/share/")[1] ?? "";
const publicView = (token: string) => viewShare(makeRequest(`/api/share/${token}`), routeCtx({ token }));

describe("view-only share link", () => {
  it("an invited member gets a view-only URL (made on first ask), the same one every time", async () => {
    const { b, folder } = await setup();
    const res = await view(b, folder.id);
    expect(res.status).toBe(200);
    const { url } = await json<ViewLinkResponse>(res);
    expect(url).toMatch(/^http:\/\/localhost\/share\/[A-Za-z0-9_-]{32}$/);
    expect((await json<ViewLinkResponse>(await view(b, folder.id))).url).toBe(url);

    // The link it made is the owner's default: on and view-only, with a different owner token.
    const link = await ShareLink.findOne({ folder: folder.id }).lean();
    expect(link).toMatchObject({ enabled: true, canCheck: false, canEdit: false });
    expect(link?.token).not.toBe(tokenOf(url));
  });

  it("stays view-only even when the owner's link allows editing", async () => {
    const { a, b, c, folder } = await setup();
    const item = await json<ItemDTO>(
      await createItem(
        makeRequest(`/api/folders/${folder.id}/items`, { method: "POST", body: { name: "Milk" }, cookie: a.cookie }),
        routeCtx({ id: folder.id })
      )
    );
    await ownerLink(a, folder.id, { canEdit: true });
    const token = tokenOf((await json<ViewLinkResponse>(await view(b, folder.id))).url);

    const pub = await json<PublicShareResponse>(await publicView(token));
    expect(pub.canCheck).toBe(false);
    expect(pub.items.map((i) => i.name)).toEqual(["Milk"]);

    const tick = await guestToggle(
      makeRequest(`/api/share/${token}/items/${item.id}/toggle`, { method: "POST", body: { done: true } }),
      routeCtx({ token, itemId: item.id })
    );
    expect(tick.status).toBe(403);

    // Joining through it gives view only.
    expect((await acceptLink(makeRequest(`/api/share/${token}/accept`, { method: "POST", cookie: c.cookie }), routeCtx({ token }))).status).toBe(201);
    const d = await json<FolderDetailDTO>(
      await getFolder(makeRequest(`/api/folders/${folder.id}`, { cookie: c.cookie }), routeCtx({ id: folder.id }))
    );
    expect(d).toMatchObject({ role: "shared", canCheck: false, canEdit: false });
  });

  it("the owner turning the link off stops it, and members can't get one", async () => {
    const { a, b, folder } = await setup();
    const token = tokenOf((await json<ViewLinkResponse>(await view(b, folder.id))).url);
    await ownerLink(a, folder.id, { enabled: false });

    expect((await publicView(token)).status).toBe(404);
    const res = await view(b, folder.id);
    expect(res.status).toBe(403);
    expect(await json<{ error: string }>(res)).toEqual({ error: "The owner has turned off link sharing for this list" });
  });

  it("the owner resetting the link kills the old view-only URL; members then get a new one", async () => {
    const { a, b, folder } = await setup();
    const old = tokenOf((await json<ViewLinkResponse>(await view(b, folder.id))).url);
    const reset = await resetLink(
      makeRequest(`/api/folders/${folder.id}/share-link/reset`, { method: "POST", cookie: a.cookie }),
      routeCtx({ id: folder.id })
    );
    expect(reset.status).toBe(200);
    expect((await publicView(old)).status).toBe(404);

    const fresh = tokenOf((await json<ViewLinkResponse>(await view(b, folder.id))).url);
    expect(fresh).not.toBe(old);
    expect((await publicView(fresh)).status).toBe(200);
  });

  it("the owner can get it too; the owner's own link response never shows it", async () => {
    const { a, folder } = await setup();
    const { url } = await json<ViewLinkResponse>(await view(a, folder.id));
    const { link } = await json<ShareLinkResponse>(await ownerLink(a, folder.id));
    expect(link?.url).not.toBe(url);
    expect(JSON.stringify(link)).not.toContain(tokenOf(url));
  });

  it("a stranger gets 404 and makes nothing; no login is 401", async () => {
    const { c, folder } = await setup();
    expect((await view(c, folder.id)).status).toBe(404);
    expect((await view(c, "not-an-id")).status).toBe(404);
    expect(await ShareLink.countDocuments({ folder: folder.id })).toBe(0);
    expect((await view(null, folder.id)).status).toBe(401);
  });
});
