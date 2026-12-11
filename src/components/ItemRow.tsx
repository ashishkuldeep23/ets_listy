"use client";

// One item in a folder: "not found" mark, tick box, details, edit / delete,
// a bookmark to save it to my profile (e.g. from a list someone shared with me),
// and a pin that keeps it at the top of its group (for me only).
// Tapping the item's name ticks it too (it is the tick box's label).
// An item with its checklist turned off has no tick box (and no "not found"):
// a dot stands in its place, and it stays "not done" in the progress.

import { useId, useState } from "react";
import {
   Bookmark,
   BookmarkCheck,
   Check,
   Dot,
   ExternalLink,
   LoaderCircle,
   PackageX,
   Pencil,
   Pin,
   Tag,
   Trash2,
   UserCheck,
   X,
} from "lucide-react";
import ItemForm, { type ItemFormValues } from "@/components/ItemForm";
import { formatPriceLine } from "@/lib/format";
import { lineTotal } from "@/lib/totals";
import type { ItemDTO } from "@/types";

interface ItemRowProps {
   item: ItemDTO;
   /** Group suggestions for the edit form. */
   groups: string[];
   canCheck: boolean;
   canEdit: boolean;
   onToggle: () => void;
   /** Shows the red "not found" mark (counts as done). Left out where it can't be sent. */
   onToggleNotFound?: () => void;
   onSave: (values: ItemFormValues) => Promise<boolean>;
   onDelete: () => void;
   /** Shows the "Save to my profile" bookmark. Return true when saved. */
   onSaveToProfile?: () => Promise<boolean>;
   /** Already in my saved items (same name + category). */
   saved?: boolean;
   /** I pinned it (shown first in its group). */
   pinned?: boolean;
   /** Pins / unpins it for me. Left out: no pin button. */
   onPin?: () => void;
}

export default function ItemRow({
   item,
   groups,
   canCheck,
   canEdit,
   onToggle,
   onToggleNotFound,
   onSave,
   onDelete,
   onSaveToProfile,
   saved = false,
   pinned = false,
   onPin,
}: ItemRowProps) {
   const [editing, setEditing] = useState(false);
   const checkboxId = useId();
   const [saving, setSaving] = useState(false);
   // Missing on copies saved before the option existed: those have a tick box.
   const hasTickBox = item.checklist !== false;
   const showNotFound = onToggleNotFound && hasTickBox;

   async function saveToProfile() {
      if (!onSaveToProfile || saving || saved) return;
      setSaving(true);
      await onSaveToProfile();
      setSaving(false);
   }

   if (editing) {
      return (
         <li className="card">
            <ItemForm
               mode="edit"
               initial={item}
               groups={groups}
               submitLabel="Save"
               onSubmit={async (values) => {
                  const ok = await onSave(values);
                  if (ok) setEditing(false);
                  return ok;
               }}
               onCancel={() => setEditing(false)}
            />
         </li>
      );
   }

   return (
      <li className="card animate-fade-up items-start gap-3 py-3">
         {/* A real checkbox (keyboard + screen readers), drawn as a round golden tick that pops in. */}

         <div className="flex flex-1 items-start gap-3">
            {hasTickBox ? (
               <span className="relative mt-0.5 flex size-5 shrink-0 items-center justify-center">
                  <input
                     id={checkboxId}
                     type="checkbox"
                     checked={item.done && !item.notFound}
                     onChange={onToggle}
                     disabled={!canCheck}
                     aria-label={`Mark ${item.name} as ${item.done ? "not done" : "done"}`}
                     className="peer size-5 cursor-pointer appearance-none rounded-full border-2 border-border transition-[color,background-color,border-color,scale] duration-150 outline-none not-disabled:active:scale-85 checked:border-primary checked:bg-primary hover:border-primary focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-60"
                  />
                  <Check
                     className="pointer-events-none absolute size-3.5 scale-0 text-on-primary transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] peer-checked:scale-100"
                     strokeWidth={3}
                     aria-hidden
                  />
               </span>
            ) : (
               // Same width as the tick box, so names stay lined up.
               <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center" title="No tick box">
                  <Dot className="size-5 text-muted" aria-hidden />
               </span>
            )}

            <div className="min-w-0 flex-1">
               <div className="flex flex-wrap items-center gap-2">
                  {/* A label, so a tap on the name works the tick box (and does nothing when it is disabled). */}
                  <label
                     htmlFor={hasTickBox ? checkboxId : undefined}
                     className={`wrap-break-word transition-colors ${canCheck && hasTickBox ? "cursor-pointer select-none" : ""} ${
                        item.notFound
                           ? "text-danger line-through decoration-2"
                           : item.done
                             ? "text-muted line-through"
                             : ""
                     }`}>
                     {item.name}
                  </label>
                  {item.notFound && (
                     <span className="inline-flex animate-pop items-center gap-1 rounded-full border border-danger/50 px-2 py-0.5 text-xs text-danger">
                        <PackageX className="size-3" aria-hidden />
                        Not found
                     </span>
                  )}
                  {item.category && (
                     <span className="inline-flex items-center gap-1 rounded-full border border-accent/40 px-2 py-0.5 text-xs text-accent">
                        <Tag className="size-3" aria-hidden />
                        {item.category}
                     </span>
                  )}
                  {formatPriceLine(item, lineTotal(item)) && (
                     <span className="text-sm font-medium text-primary">
                        {formatPriceLine(item, lineTotal(item))}
                     </span>
                  )}
               </div>
               {item.description && (
                  <p className="mt-1 text-sm wrap-break-word text-muted">
                     {item.description}
                  </p>
               )}
               {item.url && (
                  // Only http(s) links reach here (checked by the server); noopener keeps the other site away from this tab.
                  <a
                     href={item.url}
                     target="_blank"
                     rel="noopener noreferrer"
                     className="link mt-1 max-w-full text-sm">
                     <ExternalLink className="size-3.5 shrink-0" aria-hidden />
                     <span className="truncate">
                        {item.url.replace(/^https?:\/\//, "")}
                     </span>
                  </a>
               )}
               {item.done && item.doneBy && (
                  <p className="mt-1 flex animate-fade-up items-center gap-1 text-xs text-accent">
                     <UserCheck className="size-3.5" aria-hidden />
                     {item.notFound ? "marked by" : "by"} {item.doneBy.name}
                  </p>
               )}
            </div>
         </div>

         {(canEdit || onSaveToProfile || showNotFound || onPin) && (
            <div className="flex justify-end shrink-0 gap-3 text-sm">
               {onPin && (
                  <button
                     onClick={onPin}
                     className={`link ${pinned ? "text-primary hover:text-primary-hover" : "text-muted"}`}
                     title={pinned ? "Unpin" : "Pin to top"}
                     aria-pressed={pinned}>
                     {pinned ? (
                        <Pin className="size-4 animate-pop fill-primary" aria-hidden />
                     ) : (
                        <Pin className="icon-nudge" aria-hidden />
                     )}
                     <span className="sr-only">{pinned ? "Unpin" : "Pin to top"}</span>
                  </button>
               )}
               {/* "Couldn't get it": a red cross, also a real checkbox. It counts as done so nothing is left hanging. */}
               {onSaveToProfile && (
                  <button
                     onClick={saveToProfile}
                     disabled={saving || saved}
                     className={`link disabled:cursor-default ${saved ? "text-primary hover:text-primary" : ""}`}
                     title={
                        saved ? "In your saved items" : "Save to my profile"
                     }
                     aria-pressed={saved}>
                     {saving ? (
                        <LoaderCircle
                           className="size-4 animate-spin"
                           aria-hidden
                        />
                     ) : saved ? (
                        <BookmarkCheck
                           className="size-4 animate-pop"
                           aria-hidden
                        />
                     ) : (
                        <Bookmark className="icon-nudge" aria-hidden />
                     )}
                     <span className="sr-only">
                        {saved ? "In your saved items" : "Save to my profile"}
                     </span>
                  </button>
               )}
               {canEdit && (
                  <>
                     <button
                        onClick={() => setEditing(true)}
                        className="link"
                        title="Edit">
                        <Pencil className="icon-nudge" aria-hidden />
                        <span className="sr-only">Edit</span>
                     </button>
                     <button
                        onClick={onDelete}
                        className="link-danger group"
                        title="Delete">
                        <Trash2
                           className="size-4 group-hover:animate-wiggle"
                           aria-hidden
                        />
                        <span className="sr-only">Delete</span>
                     </button>
                  </>
               )}
               {showNotFound && (
                  <span className="relative mt-0.5 flex size-5 shrink-0 items-center justify-center">
                     <input
                        type="checkbox"
                        checked={item.notFound}
                        onChange={onToggleNotFound}
                        disabled={!canCheck}
                        title={
                           item.notFound
                              ? "Not found (tap to undo)"
                              : "Mark as not found"
                        }
                        aria-label={`Mark ${item.name} as ${item.notFound ? "not marked" : "not found"}`}
                        className="peer size-5 cursor-pointer appearance-none rounded-full border-2 border-danger/50 transition-colors outline-none checked:border-danger checked:bg-danger hover:border-danger focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-60"
                     />
                     <X
                        className="pointer-events-none absolute size-3.5 scale-0 text-bg transition-transform duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] peer-checked:scale-100"
                        strokeWidth={3}
                        aria-hidden
                     />
                  </span>
               )}
            </div>
         )}
      </li>
   );
}
