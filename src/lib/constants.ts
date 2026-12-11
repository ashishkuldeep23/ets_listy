// App-wide constants shared by the server and the browser.

// Folder status labels. Add a new status here only: the schema, validators,
// filter chips and badges all read from this list.
// `badge` holds theme-token classes (see "UI theme" in CLAUDE.md).
export const FOLDER_STATUSES = [
  { value: "active", label: "Active", badge: "border-accent text-accent" },
  { value: "pending", label: "Pending", badge: "border-primary text-primary" },
  { value: "completed", label: "Completed", badge: "border-border text-muted" },
] as const;

export type FolderStatus = (typeof FOLDER_STATUSES)[number]["value"];
export type FolderStatusInfo = (typeof FOLDER_STATUSES)[number];

export const STATUS_VALUES: readonly FolderStatus[] = FOLDER_STATUSES.map((s) => s.value);
/** The first status in the list is the default for new (and old, unlabelled) folders. */
export const DEFAULT_STATUS: FolderStatus = FOLDER_STATUSES[0].value;

/** True for a known folder status (also narrows the type). */
export function isFolderStatus(value: unknown): value is FolderStatus {
  return typeof value === "string" && (STATUS_VALUES as readonly string[]).includes(value);
}

/** Looks up a status by value, falling back to the default for unknown/missing ones. */
export function getStatus(value: unknown): FolderStatusInfo {
  return FOLDER_STATUSES.find((s) => s.value === value) ?? FOLDER_STATUSES[0];
}

/* ---------- list style ---------- */

// How a list looks, chosen by its owner and seen by everyone it is shared with.
// Add a choice here only (plus its token in globals.css): schema, validators and
// the style picker all read from these lists. `className` = theme-token classes.

/** Background of the list's page and its home card (screen only: the PDF stays white). */
export const LIST_BACKGROUNDS = [
  { value: "default", label: "Default", className: "" },
  { value: "ocean", label: "Ocean", className: "bg-list-ocean" },
  { value: "forest", label: "Forest", className: "bg-list-forest" },
  { value: "plum", label: "Plum", className: "bg-list-plum" },
  { value: "rust", label: "Rust", className: "bg-list-rust" },
  { value: "rose", label: "Rose", className: "bg-list-rose" },
  { value: "slate", label: "Slate", className: "bg-list-slate" },
] as const;

/** Font of the list (page, home card and PDF). The font files are set up in app/layout.tsx. */
export const LIST_FONTS = [
  { value: "default", label: "Default", className: "" },
  { value: "serif", label: "Serif", className: "font-list-serif" },
  { value: "rounded", label: "Rounded", className: "font-list-rounded" },
  { value: "elegant", label: "Elegant", className: "font-list-elegant" },
  { value: "handwritten", label: "Handwritten", className: "font-list-handwritten" },
  { value: "mono", label: "Typewriter", className: "font-list-mono" },
] as const;

export type ListBackground = (typeof LIST_BACKGROUNDS)[number]["value"];
export type ListFont = (typeof LIST_FONTS)[number]["value"];
export type ListBackgroundInfo = (typeof LIST_BACKGROUNDS)[number];
export type ListFontInfo = (typeof LIST_FONTS)[number];

export const LIST_BACKGROUND_VALUES: readonly ListBackground[] = LIST_BACKGROUNDS.map((b) => b.value);
export const LIST_FONT_VALUES: readonly ListFont[] = LIST_FONTS.map((f) => f.value);

export function isListBackground(value: unknown): value is ListBackground {
  return typeof value === "string" && (LIST_BACKGROUND_VALUES as readonly string[]).includes(value);
}
export function isListFont(value: unknown): value is ListFont {
  return typeof value === "string" && (LIST_FONT_VALUES as readonly string[]).includes(value);
}

/** Looks up a background, falling back to the default for unknown / missing ones (old lists, old cached cards). */
export function getListBackground(value: unknown): ListBackgroundInfo {
  return LIST_BACKGROUNDS.find((b) => b.value === value) ?? LIST_BACKGROUNDS[0];
}
export function getListFont(value: unknown): ListFontInfo {
  return LIST_FONTS.find((f) => f.value === value) ?? LIST_FONTS[0];
}

/* ---------- list chat ---------- */

/** Header a guest (share link, not logged in) sends with chat requests: their random id. */
export const GUEST_ID_HEADER = "x-listy-guest";

/** Shape of a guest id (random, made in the browser). */
export const GUEST_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

/** Shape of a chat message's client id (random, made in the browser so a resend isn't posted twice). */
export const CHAT_CLIENT_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

/** Window event fired after I change my profile (detail: SessionUser), so the header updates. */
export const ME_UPDATED_EVENT = "listy:me-updated";
