"use client";

// One group of items on the folder page: a header (name, progress,
// collapse, pin, rename) and its item rows. On "Ungrouped", rename means
// "give all these items a group". Open / closed is remembered on this
// device per list (lib/groupState.ts) when `stateKey` is given.

import { useState, type FormEvent, type ReactNode } from "react";
import { Check, ChevronRight, Layers, Pencil, Pin, X } from "lucide-react";
import Combobox from "@/components/Combobox";
import ErrorText from "@/components/ErrorText";
import { isGroupClosed, setGroupClosed } from "@/lib/groupState";
import { LIMITS } from "@/lib/limits";

interface GroupSectionProps {
  /** Group name, or null for "Ungrouped". */
  name: string | null;
  /** Checklist items only; total 0 hides the "done / total" count. */
  done: number;
  total: number;
  canEdit: boolean;
  /** All group names in the folder, offered when renaming (picking one merges into it). */
  groups?: string[];
  /** Return true when renamed. For "Ungrouped", `to` is always a name. */
  onRename: (to: string | null) => Promise<boolean>;
  /** The list's page path: remembers open / closed under it. Left out: always starts open. */
  stateKey?: string;
  /** I pinned this group (shown first). */
  pinned?: boolean;
  /** Pins / unpins it for me. Left out: no pin button (and none on "Ungrouped"). */
  onPin?: () => void;
  children: ReactNode;
}

export default function GroupSection({
  name,
  done,
  total,
  canEdit,
  groups = [],
  onRename,
  stateKey,
  pinned = false,
  onPin,
  children,
}: GroupSectionProps) {
  // Sections only render in the browser (after the list loads), so localStorage can be read right here.
  const [open, setOpen] = useState(() => !stateKey || !isGroupClosed(stateKey, name ?? ""));
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(name ?? "");
  const [draftError, setDraftError] = useState("");
  const ungrouped = name === null;
  const actionLabel = ungrouped ? "Group these items" : "Rename group";

  function stopRenaming() {
    setDraft(name ?? "");
    setDraftError("");
    setRenaming(false);
  }

  async function rename(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const to = draft.trim();
    // Ungrouped items need a name; for a real group an empty name moves its items to "Ungrouped".
    if (ungrouped && !to) {
      setDraftError("Enter a group name");
      return;
    }
    // Same name as now: nothing to do.
    if (to === (name ?? "")) {
      stopRenaming();
      return;
    }
    if (await onRename(to || null)) stopRenaming();
  }

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-1">
        <button
          onClick={() => {
            if (stateKey) setGroupClosed(stateKey, name ?? "", open);
            setOpen(!open);
          }}
          aria-expanded={open}
          className="flex items-center gap-2 text-left font-semibold"
        >
          <ChevronRight
            className={`size-4 text-muted transition-transform duration-200 ${open ? "rotate-90" : ""}`}
            aria-hidden
          />
          {name && <Layers className="size-4 text-accent" aria-hidden />}
          <span className={name ? "text-accent" : "text-muted"}>{name ?? "Ungrouped"}</span>
          {total > 0 && (
            <span className="text-xs font-normal text-muted">
              {done} / {total}
            </span>
          )}
          {pinned && !onPin && <Pin className="size-3.5 fill-primary text-primary" aria-label="Pinned" />}
        </button>

        {!renaming && (onPin || canEdit) && (
          <span className="ml-auto flex items-center gap-3">
            {onPin && name !== null && (
              <button
                onClick={onPin}
                className={`link text-xs ${pinned ? "text-primary hover:text-primary-hover" : "text-muted"}`}
                title={pinned ? "Unpin group" : "Pin group to top"}
                aria-pressed={pinned}
              >
                <Pin className={pinned ? "size-3.5 animate-pop fill-primary" : "size-3.5"} aria-hidden />
                <span className="sr-only">{pinned ? "Unpin group" : "Pin group to top"}</span>
              </button>
            )}
            {canEdit && (
              <button onClick={() => setRenaming(true)} className="link text-xs" title={actionLabel}>
                <Pencil className="size-3.5" aria-hidden />
                <span className="sr-only">{actionLabel}</span>
              </button>
            )}
          </span>
        )}
        {renaming && (
          <form onSubmit={rename} className="ml-auto flex gap-2">
            <Combobox
              value={draft}
              onChange={(v) => {
                setDraft(v);
                setDraftError("");
              }}
              options={groups
                .filter((g) => g !== name && g.toLowerCase().includes(draft.trim().toLowerCase()))
                .map((g) => ({ key: g, value: g, label: `Move into "${g}"` }))}
              maxLength={LIMITS.ITEM_GROUP_MAX}
              autoFocus
              placeholder={ungrouped ? "Group name" : undefined}
              aria-label={ungrouped ? "Group name for these items" : "New group name"}
              className="input w-full py-1 text-sm"
            />
            <button className="btn-secondary text-sm" title="Save">
              <Check className="icon-nudge" aria-hidden />
              <span className="sr-only">Save</span>
            </button>
            <button
              type="button"
              onClick={stopRenaming}
              className="btn-ghost text-sm"
              title="Cancel"
            >
              <X className="icon-nudge" aria-hidden />
              <span className="sr-only">Cancel</span>
            </button>
          </form>
        )}
        {renaming && draftError && <ErrorText message={draftError} className="w-full" />}
      </div>

      {open && <ul className="flex animate-fade-up flex-col gap-2">{children}</ul>}
    </section>
  );
}
