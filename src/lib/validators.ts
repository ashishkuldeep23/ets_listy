import { isActivationTokenShape } from "@/lib/activation";
import { LIMITS } from "@/lib/limits";
import { safeNextPath } from "@/lib/safeRedirect";
import {
  CHAT_CLIENT_ID_RE,
  GUEST_ID_RE,
  LIST_BACKGROUND_VALUES,
  LIST_FONT_VALUES,
  STATUS_VALUES,
  isFolderStatus,
  isListBackground,
  isListFont,
  type FolderStatus,
  type ListBackground,
  type ListFont,
} from "@/lib/constants";
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_DEFAULT_CATEGORY,
  FEEDBACK_DEFAULT_NAME,
  FEEDBACK_DEFAULT_RATING,
  isFeedbackCategory,
  type FeedbackCategory,
} from "@/lib/feedback";
import type { Result } from "@/types";

// Plain validators for request bodies. Each takes `unknown` (whatever the
// client sent) and returns either { ok: true, value } with ONLY the allowed
// fields, or { ok: false, error }. Picking fields explicitly (never
// spreading the body) stops clients from writing fields we did not intend,
// and type checks block operator objects like { "$gt": "" } (NoSQL injection).

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Body = Record<string, unknown>;
type Clean<T> = { value: T; error?: undefined } | { error: string; value?: undefined };

function isPlainObject(v: unknown): v is Body {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

function cleanName(name: unknown): Clean<string> {
  if (typeof name !== "string") return { error: "name must be a string" };
  const n = name.trim();
  if (!n) return { error: "name is required" };
  if (n.length > LIMITS.USER_NAME_MAX) return { error: `name must be at most ${LIMITS.USER_NAME_MAX} characters` };
  return { value: n };
}

function cleanEmail(email: unknown): Clean<string> {
  if (typeof email !== "string") return { error: "email must be a string" };
  const e = email.trim().toLowerCase();
  if (!e) return { error: "email is required" };
  if (e.length > LIMITS.EMAIL_MAX || !EMAIL_RE.test(e)) return { error: "email is not valid" };
  return { value: e };
}

// Passwords are not trimmed: spaces are allowed characters.
function cleanPassword(password: unknown): Clean<string> {
  if (typeof password !== "string") return { error: "password must be a string" };
  if (password.length < LIMITS.PASSWORD_MIN) {
    return { error: `password must be at least ${LIMITS.PASSWORD_MIN} characters` };
  }
  if (Buffer.byteLength(password, "utf8") > LIMITS.PASSWORD_MAX_BYTES) {
    return { error: "password is too long" };
  }
  return { value: password };
}

export interface SignupInput {
  name: string;
  email: string;
  password: string;
  /** Where to go after activating; anything unsafe becomes "/". */
  next: string;
}

/** Body for POST /api/auth/signup: { name, email, password, confirmPassword, next? }. */
export function validateSignup(body: unknown): Result<SignupInput> {
  if (!isPlainObject(body)) return fail("body must be a JSON object");

  const name = cleanName(body.name);
  if (name.error !== undefined) return fail(name.error);
  const email = cleanEmail(body.email);
  if (email.error !== undefined) return fail(email.error);
  const password = cleanPassword(body.password);
  if (password.error !== undefined) return fail(password.error);
  if (body.confirmPassword !== password.value) return fail("Passwords don't match");

  return {
    ok: true,
    value: { name: name.value, email: email.value, password: password.value, next: safeNextPath(body.next) },
  };
}

/** Body for POST /api/auth/activate: { token }. */
export function validateActivation(body: unknown): Result<{ token: string }> {
  if (!isPlainObject(body) || !isActivationTokenShape(body.token)) return fail("This link is not valid");
  return { ok: true, value: { token: body.token } };
}

export interface LoginInput {
  email: string;
  password: string;
}

/** Same message as a wrong password, so over-long input reveals nothing. */
export const INVALID_LOGIN = "Invalid email or password";

/**
 * Body for POST /api/auth/login: { email, password }.
 * Only type/presence checks here: length rules would hint at which
 * passwords can exist, and a wrong password just fails the login.
 */
export function validateLogin(body: unknown): Result<LoginInput> {
  if (!isPlainObject(body)) return fail("body must be a JSON object");
  const { email, password } = body;
  if (typeof email !== "string" || !email.trim()) return fail("email is required");
  if (typeof password !== "string" || !password) return fail("password is required");
  if (email.length > LIMITS.EMAIL_MAX || Buffer.byteLength(password, "utf8") > LIMITS.PASSWORD_MAX_BYTES) {
    return fail(INVALID_LOGIN);
  }
  return { ok: true, value: { email: email.trim().toLowerCase(), password } };
}

function cleanFolderName(name: unknown): Clean<string> {
  if (typeof name !== "string") return { error: "name must be a string" };
  const n = name.trim();
  if (!n) return { error: "name is required" };
  if (n.length > LIMITS.FOLDER_NAME_MAX) return { error: `name must be at most ${LIMITS.FOLDER_NAME_MAX} characters` };
  return { value: n };
}

/** True for a known folder status. Also used for the ?status= query param. */
export const isValidStatus = isFolderStatus;

const STATUS_ERROR = `status must be one of: ${STATUS_VALUES.join(", ")}`;

export interface CreateFolderInput {
  name: string;
  status?: FolderStatus;
}

/** Body for POST /api/folders: { name, status? }. */
export function validateCreateFolder(body: unknown): Result<CreateFolderInput> {
  if (!isPlainObject(body)) return fail("body must be a JSON object");
  const name = cleanFolderName(body.name);
  if (name.error !== undefined) return fail(name.error);

  const value: CreateFolderInput = { name: name.value };
  if (body.status !== undefined) {
    if (!isValidStatus(body.status)) return fail(STATUS_ERROR);
    value.status = body.status;
  }
  return { ok: true, value };
}

export interface UpdateFolderInput extends Partial<CreateFolderInput> {
  background?: ListBackground;
  font?: ListFont;
}

/** Body for PATCH /api/folders/:id: { name?, status?, background?, font? }, at least one field. */
export function validateUpdateFolder(body: unknown): Result<UpdateFolderInput> {
  if (!isPlainObject(body)) return fail("body must be a JSON object");

  const value: UpdateFolderInput = {};
  if (body.name !== undefined) {
    const name = cleanFolderName(body.name);
    if (name.error !== undefined) return fail(name.error);
    value.name = name.value;
  }
  if (body.status !== undefined) {
    if (!isValidStatus(body.status)) return fail(STATUS_ERROR);
    value.status = body.status;
  }
  if (body.background !== undefined) {
    if (!isListBackground(body.background)) return fail(`background must be one of: ${LIST_BACKGROUND_VALUES.join(", ")}`);
    value.background = body.background;
  }
  if (body.font !== undefined) {
    if (!isListFont(body.font)) return fail(`font must be one of: ${LIST_FONT_VALUES.join(", ")}`);
    value.font = body.font;
  }
  if (Object.keys(value).length === 0) return fail("nothing to update");
  return { ok: true, value };
}

/* ---------- items ---------- */

/**
 * Optional text field: undefined = not sent, null or "" = clear it,
 * otherwise a trimmed string within `max`.
 */
function cleanOptionalText(v: unknown, field: string, max: number): Clean<string | null | undefined> {
  if (v === undefined) return { value: undefined };
  if (v === null) return { value: null };
  if (typeof v !== "string") return { error: `${field} must be a string` };
  const t = v.trim();
  if (t.length > max) return { error: `${field} must be at most ${max} characters` };
  return { value: t || null };
}

/** Price in rupees: undefined = not sent, null = clear, else a real number 0..max. */
function cleanPrice(v: unknown): Clean<number | null | undefined> {
  if (v === undefined) return { value: undefined };
  if (v === null) return { value: null };
  // typeof check rejects "12"; isFinite rejects NaN and Infinity.
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > LIMITS.ITEM_PRICE_MAX) {
    return { error: `price must be a number from 0 to ${LIMITS.ITEM_PRICE_MAX}` };
  }
  return { value: Math.round(v * 100) / 100 }; // keep paise, drop float noise
}

/**
 * Price unit ("kg", "piece"): like optional text, but "per kg" and "/kg"
 * are stored as just "kg", since the UI always shows it as "₹40 / kg".
 */
function cleanPriceUnit(v: unknown): Clean<string | null | undefined> {
  const t = cleanOptionalText(v, "priceUnit", LIMITS.ITEM_PRICE_UNIT_MAX);
  if (t.error !== undefined || !t.value) return t;
  return { value: t.value.replace(/^(\/|per\s+)/i, "").trim() || null };
}

/**
 * A link on an item: undefined = not sent, null or "" = clear. Only http(s):
 * anything else (javascript:, data:) could run code when clicked. A bare
 * address like "example.com/work" gets https:// in front.
 */
export function cleanItemUrl(v: unknown): Clean<string | null | undefined> {
  const t = cleanOptionalText(v, "url", LIMITS.ITEM_URL_MAX);
  if (t.error !== undefined || !t.value) return t;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(t.value) ? t.value : `https://${t.value}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { error: "url is not a valid link" };
  }
  const webProtocol = parsed.protocol === "http:" || parsed.protocol === "https:";
  // A host with no dot ("work") is a typo, not a site.
  const realHost = parsed.hostname.includes(".") || parsed.hostname === "localhost";
  if (!webProtocol || !realHost) {
    return { error: "url must be a web link (http or https)" };
  }
  if (parsed.href.length > LIMITS.ITEM_URL_MAX) return { error: `url must be at most ${LIMITS.ITEM_URL_MAX} characters` };
  return { value: parsed.href };
}

/** Quantity: undefined = not sent, null = clear (counts as 1), else a number above 0 up to the max. */
function cleanQuantity(v: unknown): Clean<number | null | undefined> {
  if (v === undefined) return { value: undefined };
  if (v === null) return { value: null };
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0 || v > LIMITS.ITEM_QUANTITY_MAX) {
    return { error: `quantity must be a number above 0 and at most ${LIMITS.ITEM_QUANTITY_MAX}` };
  }
  // 3 decimals is enough for "1.25 kg"; something like 0.0001 would round to 0, which isn't a quantity.
  const q = Math.round(v * 1000) / 1000;
  return q > 0 ? { value: q } : { error: "quantity is too small" };
}

function cleanItemName(name: unknown): Clean<string> {
  if (typeof name !== "string") return { error: "name must be a string" };
  const n = name.trim();
  if (!n) return { error: "name is required" };
  if (n.length > LIMITS.ITEM_NAME_MAX) return { error: `name must be at most ${LIMITS.ITEM_NAME_MAX} characters` };
  return { value: n };
}

/** Item fields that can be changed. null means "clear this field". */
export interface ItemFieldsInput {
  name?: string;
  category?: string | null;
  price?: number | null;
  priceUnit?: string | null;
  quantity?: number | null;
  description?: string | null;
  url?: string | null;
  group?: string | null;
  /** false = no tick box on this item (left out of progress). Unset/true = a normal checklist item. */
  checklist?: boolean;
}

/** Reads the optional item fields from `body` into `out`; returns an error message or null. */
function readOptionalItemFields(body: Body, out: ItemFieldsInput): string | null {
  const category = cleanOptionalText(body.category, "category", LIMITS.ITEM_CATEGORY_MAX);
  if (category.error !== undefined) return category.error;
  const price = cleanPrice(body.price);
  if (price.error !== undefined) return price.error;
  const priceUnit = cleanPriceUnit(body.priceUnit);
  if (priceUnit.error !== undefined) return priceUnit.error;
  const quantity = cleanQuantity(body.quantity);
  if (quantity.error !== undefined) return quantity.error;
  const description = cleanOptionalText(body.description, "description", LIMITS.ITEM_DESCRIPTION_MAX);
  if (description.error !== undefined) return description.error;
  const url = cleanItemUrl(body.url);
  if (url.error !== undefined) return url.error;
  const group = cleanOptionalText(body.group, "group", LIMITS.ITEM_GROUP_MAX);
  if (group.error !== undefined) return group.error;
  if (body.checklist !== undefined && typeof body.checklist !== "boolean") return "checklist must be true or false";

  if (category.value !== undefined) out.category = category.value;
  if (price.value !== undefined) out.price = price.value;
  if (priceUnit.value !== undefined) out.priceUnit = priceUnit.value;
  if (quantity.value !== undefined) out.quantity = quantity.value;
  if (description.value !== undefined) out.description = description.value;
  if (url.value !== undefined) out.url = url.value;
  if (group.value !== undefined) out.group = group.value;
  if (typeof body.checklist === "boolean") out.checklist = body.checklist;
  return null;
}

export interface CreateItemInput extends ItemFieldsInput {
  name: string;
}

/**
 * Body for POST /api/folders/:id/items:
 * { name, category?, price?, priceUnit?, quantity?, description?, url?, group?, checklist?, saveToProfile? }.
 * `saveToProfile` is returned separately because it is not an item field.
 */
export function validateCreateItem(body: unknown): Result<{ fields: CreateItemInput; saveToProfile: boolean }> {
  if (!isPlainObject(body)) return fail("body must be a JSON object");
  const name = cleanItemName(body.name);
  if (name.error !== undefined) return fail(name.error);

  const fields: CreateItemInput = { name: name.value };
  const error = readOptionalItemFields(body, fields);
  if (error) return fail(error);

  if (body.saveToProfile !== undefined && typeof body.saveToProfile !== "boolean") {
    return fail("saveToProfile must be true or false");
  }
  return { ok: true, value: { fields, saveToProfile: body.saveToProfile === true } };
}

/** Body for PATCH /api/folders/:id/items/:itemId: any item field, at least one. */
export function validateUpdateItem(body: unknown): Result<ItemFieldsInput> {
  if (!isPlainObject(body)) return fail("body must be a JSON object");

  const value: ItemFieldsInput = {};
  if (body.name !== undefined) {
    const name = cleanItemName(body.name);
    if (name.error !== undefined) return fail(name.error);
    value.name = name.value;
  }
  const error = readOptionalItemFields(body, value);
  if (error) return fail(error);
  if (Object.keys(value).length === 0) return fail("nothing to update");
  return { ok: true, value };
}

export interface ToggleInput {
  done: boolean;
  /** Ticked off as "not found" (couldn't get it). Still counts as done. */
  notFound: boolean;
}

/** Body for the toggle routes: { done: boolean, notFound?: boolean }. notFound needs done: true. */
export function validateToggle(body: unknown): Result<ToggleInput> {
  if (!isPlainObject(body) || typeof body.done !== "boolean") return fail("done must be true or false");
  if (body.notFound !== undefined && typeof body.notFound !== "boolean") return fail("notFound must be true or false");
  const notFound = body.notFound === true;
  if (notFound && !body.done) return fail("a not-found item must be done");
  return { ok: true, value: { done: body.done, notFound } };
}

export interface RenameGroupInput {
  /** null = the "Ungrouped" items (gives them all a group). */
  from: string | null;
  /** null = move the items out of any group ("Ungrouped"). */
  to: string | null;
}

/** Body for POST /api/folders/:id/groups/rename: { from, to }. `from: null` groups the ungrouped items. */
export function validateRenameGroup(body: unknown): Result<RenameGroupInput> {
  if (!isPlainObject(body)) return fail("body must be a JSON object");
  // `from` must be sent: a missing one is a mistake, an explicit null means "Ungrouped".
  if (body.from === undefined) return fail("from is required");
  const from = cleanOptionalText(body.from, "from", LIMITS.ITEM_GROUP_MAX);
  if (from.error !== undefined) return fail(from.error);
  if (body.from !== null && !from.value) return fail("from is required");
  const to = cleanOptionalText(body.to ?? null, "to", LIMITS.ITEM_GROUP_MAX);
  if (to.error !== undefined) return fail(to.error);
  // Ungrouped → ungrouped would change nothing.
  if (from.value == null && !to.value) return fail("Enter a group name");
  return { ok: true, value: { from: from.value ?? null, to: to.value ?? null } };
}

/* ---------- pins inside a list ---------- */

export interface ListPinInput {
  kind: "item" | "group";
  /** Item id, or group name. */
  key: string;
  pinned: boolean;
}

const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;

/** Body for POST /api/folders/:id/pins: { item: id, pinned } or { group: name, pinned }. */
export function validateListPin(body: unknown): Result<ListPinInput> {
  if (!isPlainObject(body)) return fail("body must be a JSON object");
  if (typeof body.pinned !== "boolean") return fail("pinned must be true or false");
  const pinned = body.pinned;
  if ((body.item === undefined) === (body.group === undefined)) return fail("Send either item or group");
  if (body.item !== undefined) {
    if (typeof body.item !== "string" || !OBJECT_ID_RE.test(body.item)) return fail("item is not valid");
    return { ok: true, value: { kind: "item", key: body.item.toLowerCase(), pinned } };
  }
  if (typeof body.group !== "string") return fail("group must be a string");
  const group = body.group.trim();
  if (!group) return fail("group is required");
  if (group.length > LIMITS.ITEM_GROUP_MAX) return fail(`group must be at most ${LIMITS.ITEM_GROUP_MAX} characters`);
  return { ok: true, value: { kind: "group", key: group, pinned } };
}

/* ---------- saved items ---------- */

/** Saved items have the same fields as items, except `group` (that belongs to a folder). */
export type SavedItemFieldsInput = Omit<ItemFieldsInput, "group">;
export interface CreateSavedItemInput extends SavedItemFieldsInput {
  name: string;
}

/** Drops `group` from item fields (e.g. before saving them to the profile). */
export function withoutGroup<T extends { group?: unknown }>(fields: T): Omit<T, "group"> {
  const rest: T = { ...fields };
  delete rest.group;
  return rest;
}

/**
 * A unit means nothing without a price: clearing the price (null) also
 * clears the unit, unless the request says what to do with the unit itself.
 */
export function withPriceUnitRule<T extends ItemFieldsInput>(fields: T): T {
  return fields.price === null && fields.priceUnit === undefined ? { ...fields, priceUnit: null } : fields;
}

/** Body for POST /api/saved-items: { name, category?, price?, priceUnit?, quantity?, description?, url?, checklist? }. */
export function validateCreateSavedItem(body: unknown): Result<CreateSavedItemInput> {
  const r = validateCreateItem(body);
  return r.ok ? { ok: true, value: withoutGroup(r.value.fields) } : r;
}

/** Body for PATCH /api/saved-items/:id: any saved-item field, at least one. */
export function validateUpdateSavedItem(body: unknown): Result<SavedItemFieldsInput> {
  const r = validateUpdateItem(isPlainObject(body) ? withoutGroup(body) : body);
  return r.ok ? { ok: true, value: withoutGroup(r.value) } : r;
}

/** ?q= search text: trimmed, capped, empty → null. */
export function cleanSearchQuery(q: string | null): string | null {
  const t = q?.trim().slice(0, LIMITS.SEARCH_QUERY_MAX);
  return t ? t : null;
}

/* ---------- sharing ---------- */

export interface SharePermissionsInput {
  canCheck?: boolean;
  canEdit?: boolean;
}

/** Reads optional boolean canCheck / canEdit into `out`; returns an error or null. */
function readPermissions(body: Body, out: SharePermissionsInput): string | null {
  for (const key of ["canCheck", "canEdit"] as const) {
    const v = body[key];
    if (v === undefined) continue;
    if (typeof v !== "boolean") return `${key} must be true or false`;
    out[key] = v;
  }
  return null;
}

export interface CreateShareInput {
  email: string;
  canCheck: boolean;
  canEdit: boolean;
}

/** Body for POST /api/folders/:id/shares: { email, canCheck?, canEdit? }. Missing flags = false. */
export function validateCreateShare(body: unknown): Result<CreateShareInput> {
  if (!isPlainObject(body)) return fail("body must be a JSON object");
  const email = cleanEmail(body.email);
  if (email.error !== undefined) return fail(email.error);
  const perms: SharePermissionsInput = {};
  const error = readPermissions(body, perms);
  if (error) return fail(error);
  return { ok: true, value: { email: email.value, canCheck: perms.canCheck ?? false, canEdit: perms.canEdit ?? false } };
}

/** Body for PATCH .../shares/:userId and the share link: { canCheck?, canEdit? }, at least one. */
export function validateSharePermissions(body: unknown): Result<SharePermissionsInput> {
  if (!isPlainObject(body)) return fail("body must be a JSON object");
  const value: SharePermissionsInput = {};
  const error = readPermissions(body, value);
  if (error) return fail(error);
  if (Object.keys(value).length === 0) return fail("nothing to update");
  return { ok: true, value };
}

export interface ShareLinkInput extends SharePermissionsInput {
  enabled?: boolean;
}

/** Body for POST /api/folders/:id/share-link: { canCheck?, canEdit?, enabled? } (all optional). */
export function validateShareLink(body: unknown): Result<ShareLinkInput> {
  if (body === undefined || body === null) return { ok: true, value: {} };
  if (!isPlainObject(body)) return fail("body must be a JSON object");
  const value: ShareLinkInput = {};
  const error = readPermissions(body, value);
  if (error) return fail(error);
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== "boolean") return fail("enabled must be true or false");
    value.enabled = body.enabled;
  }
  return { ok: true, value };
}

/* ---------- profile ---------- */

/** Body for PATCH /api/auth/me: { name }. The email identifies the account and can't change. */
export function validateProfileUpdate(body: unknown): Result<{ name: string }> {
  if (!isPlainObject(body)) return fail("body must be a JSON object");
  if ("email" in body) return fail("email can't be changed");
  const name = cleanName(body.name);
  if (name.error !== undefined) return fail(name.error);
  return { ok: true, value: { name: name.value } };
}

/**
 * Body for POST /api/auth/password. The current password only gets type and
 * size checks: length rules are for new passwords, and older ones may not meet them.
 */
export function validatePasswordChange(body: unknown): Result<{ newPassword: string; currentPassword: string | null }> {
  if (!isPlainObject(body)) return fail("body must be a JSON object");
  const newPassword = cleanPassword(body.newPassword);
  if (newPassword.error !== undefined) return fail(newPassword.error);
  const { currentPassword } = body;
  if (currentPassword === undefined || currentPassword === null || currentPassword === "") {
    return { ok: true, value: { newPassword: newPassword.value, currentPassword: null } };
  }
  if (typeof currentPassword !== "string") return fail("current password must be a string");
  if (Buffer.byteLength(currentPassword, "utf8") > LIMITS.PASSWORD_MAX_BYTES) return fail("Your current password is wrong");
  return { ok: true, value: { newPassword: newPassword.value, currentPassword } };
}

/* ---------- feedback ---------- */

export interface FeedbackInput {
  name: string;
  category: FeedbackCategory;
  rating: number;
  message: string;
}

/** Body for creating or updating feedback: { message, name?, category?, rating? }. Empty name, category and rating take the defaults. */
export function validateFeedback(body: unknown): Result<FeedbackInput> {
  if (!isPlainObject(body)) return fail("body must be a JSON object");
  const { name, category, rating, message } = body;

  const kind = category ?? FEEDBACK_DEFAULT_CATEGORY;
  if (!isFeedbackCategory(kind)) return fail(`category must be one of: ${FEEDBACK_CATEGORIES.join(", ")}`);

  if (name !== undefined && name !== null && typeof name !== "string") return fail("name must be a string");
  const cleanedName = (name ?? "").trim() || FEEDBACK_DEFAULT_NAME;
  if (cleanedName.length > LIMITS.FEEDBACK_NAME_MAX) return fail(`name must be at most ${LIMITS.FEEDBACK_NAME_MAX} characters`);

  const stars = rating ?? FEEDBACK_DEFAULT_RATING;
  if (typeof stars !== "number" || !Number.isInteger(stars) || stars < LIMITS.FEEDBACK_RATING_MIN || stars > LIMITS.FEEDBACK_RATING_MAX) {
    return fail(`rating must be a whole number from ${LIMITS.FEEDBACK_RATING_MIN} to ${LIMITS.FEEDBACK_RATING_MAX}`);
  }

  if (typeof message !== "string") return fail("message is required");
  const text = message.trim();
  if (!text) return fail("message is required");
  if (text.length > LIMITS.FEEDBACK_MESSAGE_MAX) return fail(`message must be at most ${LIMITS.FEEDBACK_MESSAGE_MAX} characters`);

  return { ok: true, value: { name: cleanedName, category: kind, rating: stars, message: text } };
}

/* ---------- list chat ---------- */

/**
 * Body for POST …/chat: { text, clientId? }. Newlines are kept; the text is trimmed.
 * clientId is a random id from the browser: sending the same one again (a retry
 * after going offline) returns the first message instead of a copy.
 */
export function validateChatMessage(body: unknown): Result<{ text: string; clientId?: string }> {
  if (!isPlainObject(body) || typeof body.text !== "string") return fail("text must be a string");
  const text = body.text.trim();
  if (!text) return fail("message is empty");
  if (text.length > LIMITS.CHAT_MESSAGE_MAX) return fail(`message must be at most ${LIMITS.CHAT_MESSAGE_MAX} characters`);
  if (body.clientId === undefined) return { ok: true, value: { text } };
  if (typeof body.clientId !== "string" || !CHAT_CLIENT_ID_RE.test(body.clientId)) return fail("clientId is not valid");
  return { ok: true, value: { text, clientId: body.clientId } };
}

/** Body for POST …/presence: optional { leave: true } when the page closes. Empty body = heartbeat. */
export function validatePresence(body: unknown): Result<{ leave: boolean }> {
  if (body === null) return { ok: true, value: { leave: false } };
  if (!isPlainObject(body)) return fail("body must be a JSON object");
  if (body.leave !== undefined && typeof body.leave !== "boolean") return fail("leave must be true or false");
  return { ok: true, value: { leave: body.leave === true } };
}

/** A guest's id from the request header, or null if missing / malformed. */
export function cleanGuestId(value: string | null): string | null {
  return value && GUEST_ID_RE.test(value) ? value : null;
}

/** ?after= on chat reads: an ISO date. null = not given; undefined = invalid. */
export function cleanAfter(value: string | null): Date | null | undefined {
  if (value === null || value === "") return null;
  const date = new Date(value);
  return value.length <= 40 && !Number.isNaN(date.getTime()) ? date : undefined;
}
