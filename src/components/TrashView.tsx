"use client";

// Trash page body: my deleted lists, and items deleted from lists I can
// edit. Each can be restored, or deleted for good; "Empty trash" deletes
// everything shown. Entries go by themselves after LIMITS.TRASH_DAYS.
// ?list=<id> shows only what was deleted from one list (the list page links here).
// Needs the server: offline it just says so.

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, CloudOff, FileText, LayoutList, RotateCcw, Trash2, X } from "lucide-react";
import ErrorText from "@/components/ErrorText";
import Loading from "@/components/Loading";
import { ApiError, apiFetch } from "@/lib/apiClient";
import { LIMITS } from "@/lib/limits";
import type { TrashEntryDTO, TrashListResponse, TrashRestoreResponse } from "@/types";

const DAY_MS = 24 * 60 * 60 * 1000;

interface Loaded {
  entries: TrashEntryDTO[];
  /** When it was loaded, for "N days left" (kept out of render so it stays pure). */
  at: number;
}

const errorText = (err: unknown) =>
  err instanceof ApiError ? err.message : "Couldn't reach the server. Please check your connection.";

export default function TrashView() {
  const params = useSearchParams();
  const list = params.get("list");
  const query = list ? `?list=${encodeURIComponent(list)}` : "";
  const [data, setData] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  // Shown after a restore, with a link to the list.
  const [restored, setRestored] = useState<{ name: string; listId: string } | null>(null);
  // Entry being restored / deleted, so its buttons can't be pressed twice.
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    apiFetch<TrashListResponse>(`/api/trash${query}`)
      .then((res) => {
        setData({ entries: res.entries, at: Date.now() });
        setLoadError("");
      })
      .catch((err: unknown) => setLoadError(errorText(err)));
  }, [query]);

  useEffect(load, [load]);

  const drop = (ids: string[]) =>
    setData((prev) => prev && { ...prev, entries: prev.entries.filter((e) => !ids.includes(e.id)) });

  async function restore(entry: TrashEntryDTO) {
    setBusy(entry.id);
    setError("");
    setRestored(null);
    try {
      const res = await apiFetch<TrashRestoreResponse>(`/api/trash/${encodeURIComponent(entry.id)}/restore`, {
        method: "POST",
      });
      setRestored({ name: entry.name, listId: res.listId });
      // A restored list brings back the items deleted from it before: they show again on reload.
      if (entry.kind === "list") load();
      else drop([entry.id]);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  async function deleteForever(entry: TrashEntryDTO) {
    const what = entry.kind === "list" ? `the list "${entry.name}" and its items` : `"${entry.name}"`;
    if (!confirm(`Delete ${what} for good? This cannot be undone.`)) return;
    setBusy(entry.id);
    setError("");
    try {
      await apiFetch(`/api/trash/${encodeURIComponent(entry.id)}`, { method: "DELETE" });
      drop([entry.id]);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  async function emptyTrash() {
    if (!data || !confirm("Delete everything in Trash for good? This cannot be undone.")) return;
    setBusy("all");
    setError("");
    try {
      await apiFetch(`/api/trash${query}`, { method: "DELETE" });
      setData({ ...data, entries: [] });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  const lists = data?.entries.filter((e) => e.kind === "list") ?? [];
  const items = data?.entries.filter((e) => e.kind === "item") ?? [];

  return (
    <div>
      <Link href={list ? `/folders/${encodeURIComponent(list)}` : "/"} className="link group text-sm">
        <ArrowLeft className="size-4 transition-transform duration-200 group-hover:-translate-x-1" aria-hidden />
        {list ? "Back to the list" : "All lists"}
      </Link>
      <div className="mt-2 mb-1 flex flex-wrap items-center gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Trash2 className="size-6 text-primary" aria-hidden />
          Trash
        </h1>
        {data && data.entries.length > 0 && (
          <button onClick={emptyTrash} disabled={busy !== null} className="btn-secondary ml-auto text-sm text-danger">
            <Trash2 className="icon-nudge" aria-hidden />
            Empty trash
          </button>
        )}
      </div>
      <p className="mb-6 text-sm text-muted">
        Deleted lists and items stay here for {LIMITS.TRASH_DAYS} days, then they are gone for good.
        {list && (
          <>
            {" "}
            Showing what was deleted from one list.{" "}
            <Link href="/trash" className="link">
              Show all
            </Link>
          </>
        )}
      </p>

      {restored && (
        <p className="card mb-4 flex animate-fade-up flex-wrap items-center gap-2 border-primary/40 text-sm">
          <RotateCcw className="size-4 text-primary" aria-hidden />
          Restored &ldquo;{restored.name}&rdquo;.
          <Link href={`/folders/${encodeURIComponent(restored.listId)}`} className="link">
            Open the list
          </Link>
        </p>
      )}
      <ErrorText message={error} className="mb-4" />

      {!data ? (
        loadError ? (
          <div className="card flex animate-fade-up items-start gap-3">
            <CloudOff className="mt-0.5 size-5 shrink-0 text-danger" aria-hidden />
            <div>
              <ErrorText message={loadError} />
              <button onClick={load} className="link mt-2 text-sm">
                Try again
              </button>
            </div>
          </div>
        ) : (
          <Loading />
        )
      ) : data.entries.length === 0 ? (
        <div className="card flex animate-fade-up flex-col items-center gap-3 py-10 text-center text-muted">
          <Trash2 className="size-10 animate-float text-primary/70" aria-hidden />
          <p>Trash is empty.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {lists.length > 0 && (
            <TrashSection title="Lists" icon={<LayoutList className="size-4 text-accent" aria-hidden />}>
              {lists.map((e) => (
                <TrashRow key={e.id} entry={e} now={data.at} busy={busy !== null} onRestore={restore} onDelete={deleteForever} />
              ))}
            </TrashSection>
          )}
          {items.length > 0 && (
            <TrashSection title="Items" icon={<FileText className="size-4 text-accent" aria-hidden />}>
              {items.map((e) => (
                <TrashRow key={e.id} entry={e} now={data.at} busy={busy !== null} onRestore={restore} onDelete={deleteForever} />
              ))}
            </TrashSection>
          )}
        </div>
      )}
    </div>
  );
}

function TrashSection({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="flex items-center gap-2 border-b border-border pb-1 font-semibold text-accent">
        {icon}
        {title}
      </h2>
      <ul className="stagger flex flex-col gap-2">{children}</ul>
    </section>
  );
}

interface TrashRowProps {
  entry: TrashEntryDTO;
  now: number;
  busy: boolean;
  onRestore: (entry: TrashEntryDTO) => void;
  onDelete: (entry: TrashEntryDTO) => void;
}

function TrashRow({ entry, now, busy, onRestore, onDelete }: TrashRowProps) {
  const daysLeft = Math.max(1, Math.ceil((new Date(entry.expiresAt).getTime() - now) / DAY_MS));
  const deletedOn = new Date(entry.deletedAt).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  return (
    <li className="card flex animate-fade-up flex-wrap items-center gap-3 py-3">
      <div className="min-w-0 flex-1">
        <p className="wrap-break-word">{entry.name}</p>
        <p className="text-xs text-muted">
          {entry.kind === "list"
            ? `${entry.itemCount} ${entry.itemCount === 1 ? "item" : "items"}`
            : `from ${entry.listName}`}
          {" · deleted "}
          {deletedOn}
          {entry.deletedBy && ` by ${entry.deletedBy.name}`}
          {" · "}
          <span className={daysLeft <= 3 ? "text-danger" : undefined}>
            {daysLeft} {daysLeft === 1 ? "day" : "days"} left
          </span>
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        <button onClick={() => onRestore(entry)} disabled={busy} className="btn-secondary text-sm" title="Restore">
          <RotateCcw className="icon-nudge" aria-hidden />
          Restore
        </button>
        <button onClick={() => onDelete(entry)} disabled={busy} className="btn-ghost text-sm text-danger" title="Delete forever">
          <X className="icon-nudge" aria-hidden />
          <span className="sr-only">Delete forever</span>
        </button>
      </div>
    </li>
  );
}
