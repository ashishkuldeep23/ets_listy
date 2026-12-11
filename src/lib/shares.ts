import type { Types } from "mongoose";
import { connectDB } from "@/lib/db";
import { Folder } from "@/models/Folder";
import { Item, serializeItem, type ItemDoc } from "@/models/Item";
import { DEFAULT_STATUS, getListBackground, getListFont } from "@/lib/constants";
import { Share, type IShare } from "@/models/Share";
import { User } from "@/models/User";
import { ShareLink, findEnabledShareLink, newShareToken, type IShareLink } from "@/models/ShareLink";
import type { PublicShareResponse, ShareDTO, ShareLinkDTO } from "@/types";

// Helpers for the share routes.

type ShareDoc = IShare & { _id: Types.ObjectId };

/** Everyone a folder is shared with, oldest first, with their name and email (owner view). */
export async function listShares(folderId: Types.ObjectId): Promise<ShareDTO[]> {
  const shares = await Share.find({ folder: folderId }).sort({ createdAt: 1 }).lean<ShareDoc[]>();
  const users = await User.find({ _id: { $in: shares.map((s) => s.sharedWith) } })
    .select("name email")
    .lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));

  return shares.flatMap((s) => {
    const u = byId.get(String(s.sharedWith));
    // A deleted account leaves nothing to show.
    if (!u) return [];
    return [
      {
        user: { id: String(u._id), name: u.name, email: u.email },
        canCheck: s.canCheck || s.canEdit,
        canEdit: s.canEdit,
        via: s.via,
      },
    ];
  });
}

/** The share link as the owner sees it. The URL uses the origin the request came in on. */
export function serializeShareLink(link: IShareLink, origin: string): ShareLinkDTO {
  return {
    url: `${origin}/share/${link.token}`,
    canCheck: link.canCheck || link.canEdit,
    canEdit: link.canEdit,
    enabled: link.enabled,
  };
}

/** A folder's link for the owner view, or null if none was ever created. */
export async function getShareLink(folderId: Types.ObjectId, origin: string): Promise<ShareLinkDTO | null> {
  const link = await ShareLink.findOne({ folder: folderId }).lean();
  return link ? serializeShareLink(link, origin) : null;
}

export type ViewLinkResult = { ok: true; url: string } | { ok: false; reason: "off" };

/**
 * The view-only URL any member may pass on (see ShareLink). Makes the link
 * (view-only, like the owner's default) and its view token when missing.
 * The owner turning link sharing off wins: then there is no URL.
 */
export async function getOrCreateViewLink(folderId: Types.ObjectId, origin: string): Promise<ViewLinkResult> {
  const url = (viewToken: string) => `${origin}/share/${viewToken}`;
  let link = await ShareLink.findOne({ folder: folderId }).select("enabled viewToken").lean();
  if (!link) {
    try {
      await ShareLink.create({ folder: folderId, token: newShareToken() });
    } catch (err) {
      // Someone else made it at the same moment (unique folder): use theirs.
      if (!(err instanceof Error && "code" in err && err.code === 11000)) throw err;
    }
    link = await ShareLink.findOne({ folder: folderId }).select("enabled viewToken").lean();
    if (!link) throw new Error("share link missing right after create");
  }
  if (!link.enabled) return { ok: false, reason: "off" };
  if (link.viewToken) return { ok: true, url: url(link.viewToken) };
  // Only set it if still missing, so two members asking at once get the same URL.
  await ShareLink.updateOne({ folder: folderId, viewToken: { $exists: false } }, { $set: { viewToken: newShareToken() } });
  const fresh = await ShareLink.findOne({ folder: folderId }).select("viewToken").lean();
  if (!fresh?.viewToken) throw new Error("view token missing after set");
  return { ok: true, url: url(fresh.viewToken) };
}

/**
 * The public, read-only view behind a share link, or null if the token is
 * unknown, the link is off, or the list is gone. Check the token's shape
 * (isShareTokenShape) before calling.
 */
export async function getPublicShare(token: string): Promise<PublicShareResponse | null> {
  await connectDB();
  const link = await findEnabledShareLink(token);
  if (!link) return null;
  const folder = await Folder.findById(link.folder).select("name status background font").lean();
  if (!folder) return null;

  // doneBy is not populated and is cleared: anonymous visitors never see who ticked what.
  const items = await Item.find({ folder: folder._id }).sort({ position: 1 }).lean<ItemDoc[]>();
  return {
    list: {
      name: folder.name,
      status: folder.status ?? DEFAULT_STATUS,
      background: getListBackground(folder.background).value,
      font: getListFont(folder.font).value,
    },
    items: items.map((i) => ({ ...serializeItem(i), doneBy: null })),
    canCheck: link.canCheck || link.canEdit,
  };
}
