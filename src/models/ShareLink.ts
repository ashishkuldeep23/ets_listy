import { randomBytes } from "node:crypto";
import mongoose, { type Model, type Types } from "mongoose";

// A folder's share link (at most one per folder). Anyone logged in who
// opens /share/<token> while it is enabled joins the folder with the
// link's permissions. Resetting the token kills the old URL.
//
// viewToken is a second URL for the same link that is ALWAYS view-only,
// whatever the owner allowed on `token`. Members (not just the owner) can
// get it, so anyone in the list can pass on a read-only link. It follows
// the owner's switch: off (enabled: false) or reset kills it too.

export interface IShareLink {
  folder: Types.ObjectId;
  /** Random, unguessable, URL-safe. Never derived from an id. */
  token: string;
  /** Missing until a member first asks for the view-only link. */
  viewToken?: string;
  canCheck: boolean;
  canEdit: boolean;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const shareLinkSchema = new mongoose.Schema<IShareLink>(
  {
    folder: { type: mongoose.Schema.Types.ObjectId, ref: "Folder", required: true, unique: true },
    token: { type: String, required: true, unique: true },
    // Sparse: links made before this (or never asked for) have none.
    viewToken: { type: String, unique: true, sparse: true },
    canCheck: { type: Boolean, default: false },
    canEdit: { type: Boolean, default: false },
    enabled: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const ShareLink: Model<IShareLink> =
  (mongoose.models.ShareLink as Model<IShareLink> | undefined) ??
  mongoose.model<IShareLink>("ShareLink", shareLinkSchema);

/** 24 random bytes → 32 URL-safe characters (192 bits: not guessable). */
export function newShareToken(): string {
  return randomBytes(24).toString("base64url");
}

/** What a share URL allows: the folder plus the permissions to use. */
export interface ResolvedShareLink {
  folder: Types.ObjectId;
  canCheck: boolean;
  canEdit: boolean;
}

/**
 * The enabled link behind a token (owner's or view-only), or null. Every
 * /share/<token> route resolves tokens here, so a view-only URL can never
 * tick, edit or join with more than view. Check the shape first.
 */
export async function findEnabledShareLink(token: string): Promise<ResolvedShareLink | null> {
  const link = await ShareLink.findOne({ enabled: true, $or: [{ token }, { viewToken: token }] })
    .select("folder token canCheck canEdit")
    .lean();
  if (!link) return null;
  if (link.token !== token) return { folder: link.folder, canCheck: false, canEdit: false };
  return { folder: link.folder, canCheck: link.canCheck || link.canEdit, canEdit: link.canEdit };
}

/** Shape check before any DB lookup, so junk tokens are rejected cheaply. */
export function isShareTokenShape(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{32}$/.test(token);
}
