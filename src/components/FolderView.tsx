"use client";

// Folder page body: the folder header, progress, its items grouped into
// sections (add, edit, tick, delete, rename a group), price totals, and
// "Add from saved" to reuse items from my profile. Anyone who can see the
// list (even view-only) can bookmark an item into their own saved items.
// Loads the folder by the id in the URL; the API answers 404 for folders
// that don't exist or that I can't access, shown as "not found". What I may
// do (tick / edit / manage) comes from the API, not guessed here.
// Live: listens on the folder's Pusher channel, so changes made by anyone
// else show up without a refresh. The server is still the source of truth.
// Instant: my item changes go into the list's local copy first (lib/offlineLists.ts)
// and show at once; OfflineStatus sends them in the background and retries
// failures. What the server refuses is undone and reported in the header.
// Offline: if the list was saved with "Save offline", shows that copy
// (OfflineListView).
// Pins: items and groups I pin come first (mine only; needs the server).
// Deleted items go to Trash (/trash?list=<id>) and can be restored there.

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
   ArrowLeft,
   BookmarkPlus,
   CircleDashed,
   CloudOff,
   IndianRupee,
   Info,
   LogOut,
   Palette,
   SearchX,
   Trash2,
   Share2,
   ShoppingBasket,
   Users,
} from "lucide-react";
import ErrorText from "@/components/ErrorText";
import GroupSection from "@/components/GroupSection";
import Loading from "@/components/Loading";
import ItemForm, { type ItemFormValues } from "@/components/ItemForm";
import ItemRow from "@/components/ItemRow";
import ListPdfButton from "@/components/ListPdfButton";
import ListStylePanel, { type ListStyle } from "@/components/ListStylePanel";
import ListChat from "@/components/ListChat";
import ViewersButton from "@/components/ViewersButton";
import OfflineListView from "@/components/OfflineListView";
import ProgressBar from "@/components/ProgressBar";
import ReminderButton from "@/components/ReminderButton";
import SaveOfflineButton from "@/components/SaveOfflineButton";
import SavedItemPicker from "@/components/SavedItemPicker";
import SharePanel from "@/components/SharePanel";
import ViewLinkPanel from "@/components/ViewLinkPanel";
import StatusBadge from "@/components/StatusBadge";
import { useChannel } from "@/hooks/useChannel";
import { useListBackground } from "@/hooks/useListBackground";
import { useOnline } from "@/hooks/useOnline";
import { usePresence } from "@/hooks/usePresence";
import { useSavedItems } from "@/hooks/useSavedItems";
import { ApiError, apiFetch } from "@/lib/apiClient";
import { EVENTS, folderChannel } from "@/lib/channels";
import { getListBackground, getListFont } from "@/lib/constants";
import { formatRupees } from "@/lib/format";
import { useOfflineVersion } from "@/hooks/useOfflineVersion";
import {
   addOfflineItem,
   deleteOfflineItem,
   editOfflineItem,
   getOfflineList,
   isLocalItemId,
   itemFields,
   itemsWithPending,
   renameOfflineGroup,
   saveOfflineList,
   setOfflineTick,
   type OfflineItemFields,
   type OfflineList,
   type OfflineTick,
} from "@/lib/offlineLists";
import { getCachedFolder } from "@/lib/offlineHome";
import { whenOfflineReady } from "@/lib/offlineStore";
import { requestSyncNow } from "@/lib/offlineSync";
import { renameGroupState } from "@/lib/groupState";
import { checklistProgress, computeTotals, groupItems } from "@/lib/totals";
import type {
   FolderDTO,
   FolderDetailDTO,
   GroupRenamedEvent,
   ItemDTO,
   ItemListResponse,
   ListPinsResponse,
   Result,
   SavedItemDTO,
   SessionUser,
} from "@/types";

// "offline": the load failed for lack of network and there is a saved copy to show.
type LoadState = "loading" | "ready" | "notFound" | "error" | "offline";

const LOAD_TRIES = 3;

const NO_PINS: ListPinsResponse = { items: [], groups: [] };

/** Pinned first, otherwise the order given (sort() is stable). */
function pinnedFirst<T>(list: readonly T[], isPinned: (x: T) => boolean): T[] {
   return [...list].sort((a, b) => Number(isPinned(b)) - Number(isPinned(a)));
}

/** Same identity as the server uses for saved items: name + category, any case. */
const savedKey = (name: string, category: string | null) =>
   JSON.stringify([
      name.trim().toLowerCase(),
      (category ?? "").trim().toLowerCase(),
   ]);

/** True if `incoming` is at least as new as `current` (drops late, out-of-order events). */
const isNewer = (incoming: ItemDTO, current: ItemDTO) =>
   new Date(incoming.updatedAt).getTime() >=
   new Date(current.updatedAt).getTime();

/**
 * Mirrors a group rename locally. Naming the ungrouped items moves only the
 * ids the server moved, so an item someone added ungrouped meanwhile stays put.
 */
function applyGroupRename(
   items: ItemDTO[],
   { from, to, itemIds }: GroupRenamedEvent,
): ItemDTO[] {
   if (from === null) {
      const moved = new Set(itemIds ?? []);
      return items.map((i) => (moved.has(i.id) ? { ...i, group: to } : i));
   }
   return items.map((i) => (i.group === from ? { ...i, group: to } : i));
}

export default function FolderView() {
   const { id } = useParams<{ id: string }>();
   const router = useRouter();
   const online = useOnline();
   // Re-render once the offline store has been read (it may hold a copy of this list).
   const offlineVersion = useOfflineVersion();
   const offlineReady = offlineVersion >= 0;
   const path = `/folders/${id}`;
   // Bumped to load again while the offline copy is showing.
   const [attempt, setAttempt] = useState(0);
   const retry = useCallback(() => setAttempt((a) => a + 1), []);
   const [loadedFolder, setFolder] = useState<FolderDetailDTO | null>(null);
   const [items, setItems] = useState<ItemDTO[]>([]);
   const [state, setState] = useState<LoadState>("loading");
   // While the server answers, open at once from this device's copy and the home page's card (which holds my permissions).
   const instantCopy =
      !loadedFolder && state === "loading" && offlineReady
         ? getOfflineList(path)
         : null;
   const instantCard = instantCopy ? getCachedFolder(id) : null;
   const instantFolder =
      instantCopy && instantCard
         ? {
              ...instantCard,
              name: instantCopy.name,
              status: instantCopy.status,
           }
         : null;
   const folder = loadedFolder ?? instantFolder;
   // The owner's background fills the page while this list is open.
   useListBackground(folder?.background);
   // Who has this list open (viewers pill + chat); starts once the list loaded.
   const presence = usePresence(`/api/folders/${id}`, false, state === "ready");
   const [error, setError] = useState("");
   const [showPicker, setShowPicker] = useState(false);
   const [showShare, setShowShare] = useState(false);
   const [showStyle, setShowStyle] = useState(false);
   // A saved item loaded into the add form by "Edit & add". `key` remounts the form with it.
   const [prefill, setPrefill] = useState<{
      key: number;
      item: SavedItemDTO;
   } | null>(null);
   // Banner for things other people did (folder deleted, access removed).
   const [notice, setNotice] = useState("");
   // What I pinned in this list. Loaded beside the list: if it fails, nothing is pinned.
   const [pins, setPins] = useState<ListPinsResponse>(NO_PINS);
   // My saved items, only to show which items here are already bookmarked.
   const { savedItems, reload: reloadSaved } = useSavedItems("");
   const savedKeys = useMemo(
      () => new Set(savedItems.map((s) => savedKey(s.name, s.category))),
      [savedItems],
   );

   // A background send can finish while this loads, making the answer older than the
   // copy; saving it would drop queued ticks and edits of the new item. So load again.
   const loadAll = useCallback(async () => {
      const base = `/api/folders/${encodeURIComponent(id)}`;
      await whenOfflineReady();
      const copyItems = () =>
         JSON.stringify(getOfflineList(path)?.items ?? null);
      for (let tries = 1; ; tries++) {
         const before = copyItems();
         const loaded = await Promise.all([
            apiFetch<FolderDetailDTO>(base),
            apiFetch<ItemListResponse>(`${base}/items`),
         ]);
         if (tries === LOAD_TRIES || copyItems() === before) return loaded;
      }
   }, [id, path]);

   // A background send updated the copy (or another tab did): this state follows, so
   // saving it back into the copy can't undo that. Equal data keeps the old array, which ends the loop.
   useEffect(() => {
      if (!offlineReady) return;
      const kept = getOfflineList(path)?.items;
      // In an effect on purpose: SaveOfflineButton's effect (a child, so it runs first) has saved any
      // newer state by now. A store listener could run before that and bring back older items.
      if (kept)
         // eslint-disable-next-line react-hooks/set-state-in-effect
         setItems((prev) =>
            JSON.stringify(prev) === JSON.stringify(kept) ? prev : kept,
         );
   }, [offlineVersion, offlineReady, path]);

   useEffect(() => {
      if (!online) return;
      let cancelled = false;
      apiFetch<ListPinsResponse>(`/api/folders/${encodeURIComponent(id)}/pins`)
         .then((p) => !cancelled && setPins(p))
         .catch(() => {});
      return () => {
         cancelled = true;
      };
   }, [id, online]);

   // Runs again when the connection comes back (or on a retry from the offline view).
   useEffect(() => {
      if (!online) return;
      let cancelled = false;
      loadAll()
         .then(([f, list]) => {
            if (cancelled) return;
            setFolder(f);
            setItems(list.items);
            setState("ready");
         })
         .catch(async (err: unknown) => {
            await whenOfflineReady();
            if (cancelled) return;
            if (err instanceof ApiError)
               setState(err.status === 404 ? "notFound" : "error");
            else setState(getOfflineList(path) ? "offline" : "error");
         });
      return () => {
         cancelled = true;
      };
   }, [loadAll, online, path, attempt]);

   // Shows a message, then goes home (used when the folder is gone for me).
   const leaveWithNotice = useCallback(
      (message: string) => {
         setNotice(message);
         setTimeout(() => router.replace("/"), 2000);
      },
      [router],
   );

   // Reload everything: after a reconnect (events may have been missed) or
   // when my access may have changed. A 404 means my access is gone.
   const refetch = useCallback(() => {
      loadAll()
         .then(([f, list]) => {
            setFolder(f);
            setItems(list.items);
         })
         .catch((err: unknown) => {
            if (err instanceof ApiError && err.status === 404)
               leaveWithNotice("You no longer have access to this list.");
         });
   }, [loadAll, leaveWithNotice]);

   // Events carry the same DTOs the API returns (server → us: a trust boundary, hence the casts).
   useChannel(
      state === "ready" ? folderChannel(id) : null,
      {
         [EVENTS.itemCreated]: (data) => {
            const { item } = data as { item: ItemDTO };
            setItems((prev) =>
               prev.some((i) => i.id === item.id) ? prev : [...prev, item],
            );
         },
         [EVENTS.itemUpdated]: (data) => {
            const { item } = data as { item: ItemDTO };
            setItems((prev) =>
               prev.map((i) =>
                  i.id === item.id && isNewer(item, i) ? item : i,
               ),
            );
         },
         [EVENTS.itemDeleted]: (data) => {
            const { itemId } = data as { itemId: string };
            setItems((prev) => prev.filter((i) => i.id !== itemId));
         },
         [EVENTS.groupRenamed]: (data) => {
            setItems((prev) =>
               applyGroupRename(prev, data as GroupRenamedEvent),
            );
         },
         [EVENTS.folderUpdated]: (data) => {
            const { folder: f } = data as { folder: FolderDTO };
            // Keep my permissions; only the folder's own fields changed.
            setFolder((prev) =>
               prev
                  ? {
                       ...prev,
                       name: f.name,
                       status: f.status,
                       background: f.background,
                       font: f.font,
                       updatedAt: f.updatedAt,
                    }
                  : prev,
            );
         },
         [EVENTS.folderDeleted]: () =>
            leaveWithNotice("This list was deleted by its owner."),
         // Someone's permissions changed or they were removed: re-check mine.
         [EVENTS.accessChanged]: () => refetch(),
      },
      refetch,
   );

   if (notice) {
      return (
         <div className="card animate-fade-up border-primary/40">
            <p className="mb-3 flex items-center gap-2 text-primary">
               <Info className="size-5 shrink-0 animate-pop" aria-hidden />
               {notice}
            </p>
            <Link href="/" className="link">
               <ArrowLeft className="icon-nudge" aria-hidden />
               Back to lists
            </Link>
         </div>
      );
   }

   if (state === "offline" || (!online && offlineReady && getOfflineList(path)))
      return <OfflineListView path={path} onRetry={retry} />;
   // Offline with no saved copy: nothing will load, say so instead of spinning.
   if (state === "loading" && online && !folder) return <Loading />;

   if ((state !== "ready" && !instantFolder) || !folder) {
      return (
         <div className="card animate-fade-up">
            <h1 className="mb-2 flex items-center gap-2 text-xl font-semibold">
               {state === "notFound" ? (
                  <SearchX
                     className="size-6 animate-pop text-muted"
                     aria-hidden
                  />
               ) : (
                  <CloudOff
                     className="size-6 animate-pop text-danger"
                     aria-hidden
                  />
               )}
               {state === "notFound"
                  ? "List not found"
                  : "Could not load this list"}
            </h1>
            <p className="mb-4 text-muted">
               {state === "notFound"
                  ? "It may have been deleted, or you don't have access to it."
                  : "Please check your connection and try again."}
            </p>
            <Link href="/" className="link">
               <ArrowLeft className="icon-nudge" aria-hidden />
               Back to lists
            </Link>
         </div>
      );
   }

   const itemsUrl = `/api/folders/${folder.id}/items`;
   // What to show: the server's items with my unsent changes on top.
   const copy = offlineReady ? getOfflineList(path) : null;
   const shown = copy ? itemsWithPending(copy) : items;
   // Group suggestions come from the items themselves, so a group disappears once its last item does.
   const groups = [
      ...new Set(shown.flatMap((i) => (i.group ? [i.group] : []))),
   ].sort((a, b) => a.localeCompare(b));

   // Changes are queued on the copy, so one must exist even with "Keep all lists offline" off.
   const ensureCopy = () => {
      if (getOfflineList(path)) return;
      saveOfflineList({
         path,
         name: folder.name,
         status: folder.status,
         items,
         toggleBase: folder.canCheck ? itemsUrl : null,
         canEdit: folder.canEdit,
         auto: true,
      });
   };

   // Shows why a change wasn't queued; otherwise sends it now. True if queued (so a form can reset).
   const queued = (result: Result<unknown>): boolean => {
      setError(result.ok ? "" : result.error);
      if (result.ok) requestSyncNow();
      return result.ok;
   };

   // Runs a request and shows its error message; returns true on success.
   async function run(fn: () => Promise<void>): Promise<boolean> {
      setError("");
      try {
         await fn();
         return true;
      } catch (err) {
         setError(err instanceof Error ? err.message : "Something went wrong");
         return false;
      }
   }

   // The bookmark only reflects the server; a failed reload just leaves it as it was.
   const refreshSaved = () => reloadSaved().catch(() => {});

   // Bookmark on an item: copy it into MY saved items (works on lists shared with me too).
   // Group is left out: it belongs to this list.
   const saveToProfile = (item: OfflineItemFields) =>
      run(async () => {
         const {
            name,
            category,
            price,
            priceUnit,
            quantity,
            description,
            url,
            checklist,
         } = item;
         await apiFetch("/api/saved-items", {
            method: "POST",
            body: JSON.stringify({
               name,
               category,
               price,
               priceUnit,
               quantity,
               description,
               url: url ?? null,
               checklist: checklist !== false,
            }),
         });
         await refreshSaved();
      });

   const addItem = async (values: ItemFormValues) => {
      ensureCopy();
      const ok = queued(addOfflineItem(path, itemFields(values)));
      if (ok) {
         setPrefill(null);
         if (values.saveToProfile) void saveToProfile(values);
      }
      return ok;
   };

   // "Add" in the saved-items panel: copy the saved item into this folder as-is.
   const addFromSaved = (saved: SavedItemDTO, group: string | null) =>
      addItem({
         name: saved.name,
         category: saved.category,
         price: saved.price,
         priceUnit: saved.priceUnit,
         quantity: saved.quantity,
         description: saved.description,
         url: saved.url,
         group,
         checklist: saved.checklist !== false,
      });

   const saveItem = async (item: ItemDTO, values: ItemFormValues) => {
      ensureCopy();
      return queued(editOfflineItem(path, item.id, itemFields(values)));
   };

   // `from: null` names the "Ungrouped" items: they all move into group `to`.
   const renameGroup = async (from: string | null, to: string | null) => {
      ensureCopy();
      const ok = queued(renameOfflineGroup(path, from, to));
      // A closed group stays closed under its new name, and my pin follows it (the server moves it too).
      if (ok && from !== null && to !== null) {
         renameGroupState(path, from, to);
         setPins((p) => ({
            ...p,
            groups: p.groups.includes(from)
               ? [...new Set([...p.groups.filter((g) => g !== from), to])]
               : p.groups,
         }));
      }
      return ok;
   };

   // Shows at once; put back if the server says no.
   async function togglePin(kind: "item" | "group", key: string) {
      const field = kind === "item" ? "items" : "groups";
      const pinned = !pins[field].includes(key);
      const flip = (on: boolean) =>
         setPins((p) => ({
            ...p,
            [field]: on ? [...p[field], key] : p[field].filter((k) => k !== key),
         }));
      setError("");
      flip(pinned);
      try {
         const res = await apiFetch<ListPinsResponse>(
            `/api/folders/${encodeURIComponent(id)}/pins`,
            { method: "POST", body: JSON.stringify({ [kind]: key, pinned }) },
         );
         setPins(res);
      } catch (err) {
         flip(!pinned);
         setError(
            err instanceof ApiError
               ? err.message
               : "Couldn't reach the server. Please try again.",
         );
      }
   }

   // The server moves the list to "completed" once every item is done; mirror
   // it here so it shows at once, even without live updates.
   function completeIfAllDone(list: OfflineList | null) {
      const next = list ? itemsWithPending(list) : [];
      if (next.length === 0 || !next.every((i) => i.done)) return;
      setFolder((prev) =>
         prev && prev.status !== "completed"
            ? { ...prev, status: "completed" }
            : prev,
      );
   }

   const setTick = (item: ItemDTO, tick: OfflineTick) => {
      ensureCopy();
      setError("");
      completeIfAllDone(setOfflineTick(path, item.id, tick));
      requestSyncNow();
   };

   // Ticking a "not found" item marks it found (done), not undone.
   const toggleItem = (item: ItemDTO) =>
      setTick(item, { done: item.notFound || !item.done, notFound: false });
   const toggleNotFound = (item: ItemDTO) =>
      setTick(item, { done: !item.notFound, notFound: !item.notFound });

   function deleteItem(item: ItemDTO) {
      if (!confirm(`Delete "${item.name}"? You can restore it from Trash for 30 days.`))
         return;
      ensureCopy();
      setError("");
      completeIfAllDone(deleteOfflineItem(path, item.id));
      requestSyncNow();
   }

   // Owner only. Shows at once; put back if the server says no.
   async function changeStyle(changes: Partial<ListStyle>) {
      const before = folder && {
         background: folder.background,
         font: folder.font,
      };
      setFolder((prev) => (prev ? { ...prev, ...changes } : prev));
      const ok = await run(async () => {
         await apiFetch(`/api/folders/${encodeURIComponent(id)}`, {
            method: "PATCH",
            body: JSON.stringify(changes),
         });
      });
      if (!ok && before)
         setFolder((prev) => (prev ? { ...prev, ...before } : prev));
   }

   // A shared user removes their own access ("Leave list").
   async function leaveFolder() {
      if (
         !confirm(
            `Leave "${folder?.name}"? It will disappear from your lists.`,
         )
      )
         return;
      const ok = await run(async () => {
         const me = await apiFetch<SessionUser>("/api/auth/me");
         await apiFetch(`/api/folders/${id}/shares/${me.id}`, {
            method: "DELETE",
         });
      });
      if (ok) router.replace("/");
   }

   const progress = checklistProgress(shown);
   const totals = computeTotals(shown);
   // Pinned groups first, and pinned items first inside each group.
   const pinnedItems = new Set(pins.items);
   const pinnedGroups = new Set(pins.groups);
   const sections = pinnedFirst(groupItems(shown), ([key]) =>
      pinnedGroups.has(key),
   ).map(
      ([key, list]) =>
         [key, pinnedFirst(list, (i) => pinnedItems.has(i.id))] as const,
   );
   // Pins live on the server: no pin buttons offline, or on an item not sent yet.
   const canPin = online && state === "ready";

   return (
      // Bottom padding keeps the last card clear of the chat button.
      <div className={`pb-20 ${getListFont(folder.font).className}`}>
         <Link href="/" className="link group text-sm">
            <ArrowLeft
               className="size-4 transition-transform duration-200 group-hover:-translate-x-1"
               aria-hidden
            />
            All lists
         </Link>
         <div className="mt-2 mb-1 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold wrap-break-word text-primary">
               {folder.name}
            </h1>
            <StatusBadge status={folder.status} />
            <div className="ml-auto flex gap-2">
               <ViewersButton people={presence.people} />
               <ReminderButton folderId={folder.id} listName={folder.name} />
               {/* Only once loaded: it saves `items` into the copy, and they are still empty before that. */}
               {state === "ready" && (
                  <SaveOfflineButton
                     path={path}
                     name={folder.name}
                     status={folder.status}
                     items={items}
                     toggleBase={folder.canCheck ? itemsUrl : null}
                     canEdit={folder.canEdit}
                     onSynced={refetch}
                  />
               )}
               <ListPdfButton
                  name={folder.name}
                  status={folder.status}
                  font={folder.font}
                  items={shown}
               />
               {folder.canEdit && (
                  <Link
                     href={`/trash?list=${encodeURIComponent(folder.id)}`}
                     className="btn-secondary text-sm"
                     title="Deleted items (Trash)">
                     <Trash2 className="icon-nudge" aria-hidden />
                     <span className="sr-only">Deleted items (Trash)</span>
                  </Link>
               )}
               {folder.canManage && !showStyle && (
                  <button
                     onClick={() => setShowStyle(true)}
                     className="btn-secondary text-sm"
                     title="List style">
                     <Palette className="icon-nudge" aria-hidden />
                     <span className="sr-only">List style</span>
                  </button>
               )}
               {/* Everyone gets Share: the owner manages people + the link, members get a view-only link. */}
               {!showShare && (
                  <button
                     onClick={() => setShowShare(true)}
                     className="btn-secondary text-sm"
                     title="Share">
                     <Share2 className="icon-nudge" aria-hidden />
                     <span className="sr-only">Share</span>
                  </button>
               )}
            </div>
         </div>
         {folder.role === "shared" && (
            <div className="mb-2 flex flex-wrap items-center gap-3 text-sm text-muted">
               <span className="flex items-center gap-1">
                  <Users className="size-4" aria-hidden />
                  Shared by{" "}
                  <span className="text-accent">
                     {folder.sharedBy?.name ?? "someone"}
                  </span>
                  {!folder.canCheck && " · view only"}
                  {folder.canCheck &&
                     !folder.canEdit &&
                     " · you can tick items"}
                  {folder.canEdit && " · you can edit items"}
               </span>
               <button
                  onClick={leaveFolder}
                  className="link-danger ml-auto"
                  title="Leave list">
                  <LogOut className="icon-nudge" aria-hidden />
                  <span className="sr-only">Leave list</span>
               </button>
            </div>
         )}
         {progress.total > 0 ? (
            <div className="mt-2 mb-6">
               <ProgressBar done={progress.done} total={progress.total} />
            </div>
         ) : (
            <div className="mb-4" />
         )}

         {showShare &&
            (folder.canManage ? (
               <SharePanel
                  folderId={folder.id}
                  onClose={() => setShowShare(false)}
               />
            ) : (
               <ViewLinkPanel
                  folderId={folder.id}
                  listName={folder.name}
                  onClose={() => setShowShare(false)}
               />
            ))}
         {showStyle && folder.canManage && (
            <ListStylePanel
               value={{
                  background: getListBackground(folder.background).value,
                  font: getListFont(folder.font).value,
               }}
               onChange={(changes) => void changeStyle(changes)}
               onClose={() => setShowStyle(false)}
               disabled={!online}
            />
         )}

         {folder.canEdit && (
            <>
               <div className="card mb-3">
                  <ItemForm
                     key={prefill?.key ?? "new"}
                     initial={prefill?.item}
                     // submitLabel="Add"
                     submitLabel=""
                     groups={groups}
                     showSaveToProfile
                     onSubmit={addItem}
                  />
               </div>
               {showPicker ? (
                  <SavedItemPicker
                     groups={groups}
                     onAdd={addFromSaved}
                     onEditAndAdd={(item) => {
                        setPrefill({ key: Date.now(), item });
                        window.scrollTo({ top: 0, behavior: "smooth" });
                     }}
                     onClose={() => setShowPicker(false)}
                  />
               ) : (
                  <button
                     onClick={() => setShowPicker(true)}
                     className="btn-secondary mb-6 text-sm">
                     <BookmarkPlus className="icon-nudge" aria-hidden />
                     Add from saved
                  </button>
               )}
            </>
         )}

         <ErrorText message={error} className="mb-4" />

         {shown.length === 0 ? (
            <div className="card flex animate-fade-up flex-col items-center gap-3 py-10 text-center text-muted">
               <ShoppingBasket
                  className="size-10 animate-float text-primary/70"
                  aria-hidden
               />
               <p>
                  No items yet.{folder.canEdit && " Add your first one above."}
               </p>
            </div>
         ) : (
            <div className="flex flex-col gap-6">
               {sections.map(([key, sectionItems]) => (
                  <GroupSection
                     key={key || "__ungrouped"}
                     name={key || null}
                     {...checklistProgress(sectionItems)}
                     canEdit={folder.canEdit}
                     groups={groups}
                     stateKey={path}
                     pinned={pinnedGroups.has(key)}
                     onPin={
                        canPin && key
                           ? () => void togglePin("group", key)
                           : undefined
                     }
                     onRename={(to) => renameGroup(key || null, to)}>
                     {sectionItems.map((item) => (
                        <ItemRow
                           // Not the id: a new item's id changes once it reaches the server, and that
                           // must not remount the row. Names are unique within a list.
                           key={item.name.trim().toLowerCase()}
                           item={item}
                           groups={groups}
                           canCheck={folder.canCheck}
                           canEdit={folder.canEdit}
                           onToggle={() => toggleItem(item)}
                           onToggleNotFound={() => toggleNotFound(item)}
                           onSave={(values) => saveItem(item, values)}
                           onDelete={() => deleteItem(item)}
                           onSaveToProfile={() => saveToProfile(item)}
                           saved={savedKeys.has(
                              savedKey(item.name, item.category),
                           )}
                           pinned={pinnedItems.has(item.id)}
                           onPin={
                              canPin && !isLocalItemId(item.id)
                                 ? () => void togglePin("item", item.id)
                                 : undefined
                           }
                        />
                     ))}
                  </GroupSection>
               ))}

               {totals.total > 0 && (
                  <div className="card flex flex-wrap justify-between gap-4">
                     <div>
                        <p className="flex items-center gap-1 text-sm text-muted">
                           <IndianRupee className="size-3.5" aria-hidden />
                           Total
                        </p>
                        <p className="text-xl font-semibold text-primary">
                           {formatRupees(totals.total)}
                        </p>
                     </div>
                     <div>
                        <p className="flex items-center gap-1 text-sm text-muted">
                           <CircleDashed className="size-3.5" aria-hidden />
                           Remaining (not ticked)
                        </p>
                        <p className="text-xl font-semibold text-accent">
                           {formatRupees(totals.remaining)}
                        </p>
                     </div>
                     {totals.unpriced > 0 && (
                        <p className="w-full text-xs text-muted">
                           {totals.unpriced}{" "}
                           {totals.unpriced === 1 ? "item has" : "items have"}{" "}
                           no price and {totals.unpriced === 1 ? "is" : "are"}{" "}
                           not counted.
                        </p>
                     )}
                  </div>
               )}
            </div>
         )}

         <ListChat
            base={`/api/folders/${folder.id}`}
            folderId={folder.id}
            presence={presence}
         />
      </div>
   );
}
