// Which groups I closed on each list, kept on this device (localStorage) so
// a closed group stays closed after a refresh. Plain UI state: never sent
// anywhere, and cleared on logout with the rest of this device's list data.
// Lists are keyed by their page path ("/folders/<id>", "/share/<token>").

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const KEY = "listy:closed-groups";
/** Lists remembered; the ones touched longest ago are forgotten first. */
export const MAX_LISTS = 200;

/** List path → closed group keys ("" = Ungrouped, like UNGROUPED in lib/totals.ts). */
type Closed = Record<string, string[]>;

function browserStore(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null; // storage blocked (private mode, settings)
  }
}

function read(store: Store | null): Closed {
  try {
    const parsed: unknown = JSON.parse(store?.getItem(KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Closed = {};
    for (const [list, groups] of Object.entries(parsed)) {
      if (Array.isArray(groups)) out[list] = groups.filter((g): g is string => typeof g === "string");
    }
    return out;
  } catch {
    return {};
  }
}

function write(store: Store | null, closed: Closed): void {
  try {
    store?.setItem(KEY, JSON.stringify(closed));
  } catch {
    // Full or blocked: the group just opens again next time.
  }
}

/** True if I closed this group on this list last time. */
export function isGroupClosed(list: string, group: string, store = browserStore()): boolean {
  return read(store)[list]?.includes(group) ?? false;
}

/** Remembers a group as closed (or open again). */
export function setGroupClosed(list: string, group: string, closed: boolean, store = browserStore()): void {
  const all = read(store);
  const groups = (all[list] ?? []).filter((g) => g !== group);
  if (closed) groups.push(group);
  // Re-added at the end: object keys keep insertion order, so the first key is the oldest.
  delete all[list];
  if (groups.length > 0) all[list] = groups;
  const lists = Object.keys(all);
  for (const old of lists.slice(0, Math.max(0, lists.length - MAX_LISTS))) delete all[old];
  write(store, all);
}

/** A group was renamed: its open / closed state goes with it. */
export function renameGroupState(list: string, from: string, to: string, store = browserStore()): void {
  if (!isGroupClosed(list, from, store)) return;
  setGroupClosed(list, from, false, store);
  setGroupClosed(list, to, true, store);
}

/** On logout: group names are list data, so they don't stay behind for the next person. */
export function clearGroupState(store = browserStore()): void {
  try {
    store?.removeItem(KEY);
  } catch {}
}
