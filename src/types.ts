// Types shared by the API and the UI. These describe what the API sends
// over the wire (dates arrive as ISO strings in the browser).

import type { FolderStatus, ListBackground, ListFont } from "@/lib/constants";
import type { FeedbackCategory } from "@/lib/feedback";

/** The logged-in user, as returned by /api/auth/me. */
export interface SessionUser {
  id: string;
  name: string;
  email: string;
}

/** GET /api/auth/password. */
export interface PasswordStatus {
  /** False when only Google login is on. */
  allowed: boolean;
  hasPassword: boolean;
}

/** POST /api/auth/signup: the activation email went to this address. */
export interface SignupPendingResponse {
  email: string;
}

/** POST /api/auth/activate: the new account, and where to go next. */
export interface ActivationResponse extends SessionUser {
  next: string;
}

/** One feedback entry. Who wrote it stays hidden: only the name they chose, and whether it is mine. */
export interface FeedbackDTO {
  id: string;
  name: string;
  category: FeedbackCategory;
  rating: number;
  message: string;
  mine: boolean;
  createdAt: string | Date;
  updatedAt: string | Date;
}

export interface FeedbackListResponse {
  feedback: FeedbackDTO[];
}

/** A folder as the API returns it. */
export interface FolderDTO {
  id: string;
  name: string;
  status: FolderStatus;
  /** Set by the owner; everyone who sees the list sees it this way. Missing on cards cached before styles existed. */
  background?: ListBackground;
  font?: ListFont;
  createdAt: string | Date;
  updatedAt: string | Date;
}

/** My reminder for a list. Private: other members have their own. */
export interface ReminderDTO {
  remindAt: string | Date;
  /** The notification has gone out. */
  sent: boolean;
}

export interface ReminderResponse {
  reminder: ReminderDTO | null;
}

/** What the caller may do with a folder (see lib/access.ts). */
export interface FolderPermissions {
  role: "owner" | "shared";
  canCheck: boolean;
  canEdit: boolean;
  canManage: boolean;
  /** For shared folders: the owner who shared it. null for my own folders. */
  sharedBy: UserRef | null;
}

/** GET /api/folders/:id */
export interface FolderDetailDTO extends FolderDTO, FolderPermissions {}

/** Count of my folders per status, plus "all". */
export type FolderCounts = Record<FolderStatus | "all", number>;

/** Folder card on the home page: the folder, what I may do, and item progress. */
export interface FolderSummaryDTO extends FolderDTO, FolderPermissions {
  /** Checklist items only (items with a tick box); 0 = no progress to show. */
  itemCount: number;
  doneCount: number;
  /** My own reminder for it. Missing on cards saved on this device before this existed. */
  reminder?: ReminderDTO | null;
  /** I pinned it (pins are per user). Missing on cards saved on this device before pins existed. */
  pinned?: boolean;
}

/** PUT / DELETE /api/folders/:id/pin */
export interface PinResponse {
  pinned: boolean;
}

/** Which folders the home page lists. */
export type FolderScope = "mine" | "shared";

/** GET /api/folders */
export interface FolderListResponse {
  folders: FolderSummaryDTO[];
  counts: FolderCounts;
}

/** A user shown next to something they did (e.g. who ticked an item). Never includes email. */
export interface UserRef {
  id: string;
  name: string;
}

/** One person a folder is shared with, as the owner sees it. */
export interface ShareDTO {
  /** Email is shown to the owner only, who typed it in to share. */
  user: UserRef & { email: string };
  canCheck: boolean;
  canEdit: boolean;
  via: "email" | "link";
}

/** A folder's share link, as the owner sees it. */
export interface ShareLinkDTO {
  url: string;
  canCheck: boolean;
  canEdit: boolean;
  enabled: boolean;
}

/** GET /api/folders/:id/shares */
export interface ShareListResponse {
  shares: ShareDTO[];
  link: ShareLinkDTO | null;
}

/** GET / POST /api/folders/:id/share-link */
export interface ShareLinkResponse {
  link: ShareLinkDTO | null;
}

/** POST /api/folders/:id/share-link/view: a view-only link any member can pass on. */
export interface ViewLinkResponse {
  url: string;
}

/** A user found by GET /api/users/search, to invite to a list. */
export interface UserSearchResult extends UserRef {
  email: string;
}

/** GET /api/users/search?q= */
export interface UserSearchResponse {
  users: UserSearchResult[];
}

/** POST /api/share/:token/accept */
export interface AcceptShareResponse {
  folderId: string;
}

/**
 * GET /api/share/:token: what anyone with the link sees, logged in or not.
 * Only the list's name and status plus its items, with `doneBy` always null
 * so no user names reach anonymous visitors.
 */
export interface PublicShareResponse {
  list: Pick<FolderDTO, "name" | "status" | "background" | "font">;
  items: ItemDTO[];
  /** The owner allowed ticking on this link: anyone with it may tick, even logged out. */
  canCheck: boolean;
}

/** An item inside a folder. Optional fields are null when not set. */
export interface ItemDTO {
  id: string;
  folderId: string;
  name: string;
  category: string | null;
  /** Rupees. */
  price: number | null;
  /** What the price is for, e.g. "kg" → "₹40 / kg". null = the price is for the item as a whole. */
  priceUnit: string | null;
  /** How many (may be a decimal, e.g. 2.5 kg). null = 1. Item total = price × quantity. */
  quantity: number | null;
  description: string | null;
  /** An http(s) link (e.g. to someone's work). null = none. */
  url: string | null;
  /** Group name inside the folder (e.g. "Vegetables"); null = ungrouped. */
  group: string | null;
  /** false = shown without a tick box; left out of progress (done / total). */
  checklist: boolean;
  done: boolean;
  doneBy: UserRef | null;
  doneAt: string | Date | null;
  /** Marked "not found" (done is true too, so it counts as done). */
  notFound: boolean;
  position: number;
  createdAt: string | Date;
  updatedAt: string | Date;
}

/** GET /api/folders/:id/items */
export interface ItemListResponse {
  items: ItemDTO[];
  total: number;
  done: number;
  /** Distinct group names in this folder, sorted. */
  groups: string[];
}

/** POST /api/folders/:id/groups/rename */
export interface RenameGroupResponse {
  updated: number;
  /** Only when grouping the ungrouped items (from: null): exactly which items moved. */
  itemIds?: string[];
}

/** group.renamed on a folder channel. `from: null` = the ungrouped items listed in `itemIds` got group `to`. */
export interface GroupRenamedEvent {
  from: string | null;
  to: string | null;
  itemIds?: string[];
}

/** An item saved to the user's profile for reuse in any folder. Private to its owner. */
export interface SavedItemDTO {
  id: string;
  name: string;
  category: string | null;
  price: number | null;
  priceUnit: string | null;
  quantity: number | null;
  description: string | null;
  url: string | null;
  /** Carried into a list when the saved item is added: false = no tick box. */
  checklist: boolean;
  createdAt: string | Date;
  updatedAt: string | Date;
}

/** GET /api/saved-items */
export interface SavedItemListResponse {
  savedItems: SavedItemDTO[];
}

/** folder.progress on a user channel: new counts for one folder card. */
export interface FolderProgressEvent {
  folderId: string;
  itemCount: number;
  doneCount: number;
  /** The folder was deleted: remove the card. */
  deleted?: true;
}

/** folder.access on a user channel: a folder was shared with me, or I lost it. */
export interface FolderAccessEvent {
  folderId: string;
  removed?: true;
}

/** Result of a request-body validator: only allowed fields, or an error. */
export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** One chat message on a list. Names only, never emails. */
export interface ChatMessageDTO {
  id: string;
  folderId: string;
  text: string;
  authorName: string;
  /** The author's user id, or null for a guest (share link, not logged in). */
  authorId: string | null;
  /** Written by whoever asked (set per request; false in live events). */
  mine: boolean;
  createdAt: string | Date;
}

/** GET …/chat */
export interface ChatListResponse {
  messages: ChatMessageDTO[];
}

/** Someone who has the list open right now. */
export interface ActivePerson {
  /** A guest's label ("Guest 3FA2"); the UI shows guests as "Anonymous". */
  name: string;
  /** Only sent to logged-in members of the list; null for guests and for guest viewers. */
  email: string | null;
  guest: boolean;
  me: boolean;
}

/** POST …/presence */
export interface PresenceResponse {
  people: ActivePerson[];
  /** Newest message time, so the chat button can show an unread dot. */
  lastMessageAt: string | Date | null;
}

/** User channel `chat.notice` / GET /api/chat/recent: a message in a list I'm in (for the toast). */
export interface ChatNoticeEvent {
  id: string;
  folderId: string;
  folderName: string;
  authorName: string;
  /** Start of the message only. */
  text: string;
  createdAt: string | Date;
}

/** GET /api/chat/recent */
export interface ChatNoticeResponse {
  notices: ChatNoticeEvent[];
}

/** GET /api/folders/:id/pins: what I pinned inside this list (pins are mine only). */
export interface ListPinsResponse {
  /** Item ids. */
  items: string[];
  /** Group names. */
  groups: string[];
}

/** One deleted list or item in Trash. */
export interface TrashEntryDTO {
  id: string;
  kind: "list" | "item";
  /** The list's or the item's name. */
  name: string;
  /** The list it is (or was) in. */
  listId: string;
  listName: string;
  /** Items inside a deleted list; 1 for an item. */
  itemCount: number;
  /** Who deleted it, by name only. */
  deletedBy: UserRef | null;
  deletedAt: string | Date;
  /** After this it is deleted for good. */
  expiresAt: string | Date;
}

/** GET /api/trash */
export interface TrashListResponse {
  entries: TrashEntryDTO[];
}

/** POST /api/trash/:id/restore */
export interface TrashRestoreResponse {
  kind: "list" | "item";
  listId: string;
}
