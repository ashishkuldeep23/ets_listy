"use client";

// Share panel for people the list was shared with (not the owner): a
// view-only link they can copy and pass on. It never gives tick/edit rights;
// those stay with the owner's SharePanel.

import { useEffect, useState } from "react";
import { Check, Copy, Eye, Share2, X } from "lucide-react";
import ErrorText from "@/components/ErrorText";
import Loading from "@/components/Loading";
import { apiFetch } from "@/lib/apiClient";
import type { ViewLinkResponse } from "@/types";

interface ViewLinkPanelProps {
  folderId: string;
  listName: string;
  onClose: () => void;
}

export default function ViewLinkPanel({ folderId, listName, onClose }: ViewLinkPanelProps) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  // Briefly swaps the Copy icon for a tick after copying.
  const [copied, setCopied] = useState(false);
  // Only phones and some browsers have a share sheet. Safe to read while rendering: this panel
  // only appears after a tap, never in the server HTML, so there's no hydration mismatch.
  const canShareSheet = typeof navigator !== "undefined" && typeof navigator.share === "function";

  useEffect(() => {
    let cancelled = false;
    apiFetch<ViewLinkResponse>(`/api/folders/${folderId}/share-link/view`, { method: "POST" })
      .then((data) => !cancelled && setUrl(data.url))
      .catch((err: Error) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
  }, [folderId]);

  async function copyLink() {
    if (!url) return;
    setError("");
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setError("Couldn't copy. Select the link and copy it yourself.");
    }
  }

  async function openShareSheet() {
    if (!url) return;
    try {
      await navigator.share({ title: listName, url });
    } catch {
      // Closing the share sheet also lands here: nothing to report.
    }
  }

  return (
    <div className="card mb-6 flex animate-fade-up flex-col gap-3 border-primary/40">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-semibold text-primary">
          <Share2 className="size-5" aria-hidden />
          Share this list
        </h2>
        <button onClick={onClose} className="btn-ghost text-sm" title="Close">
          <X className="icon-nudge" aria-hidden />
          <span className="sr-only">Close</span>
        </button>
      </div>

      <ErrorText message={error} />
      {!url && !error && <Loading />}
      {url && (
        <>
          <div className="flex flex-wrap gap-2">
            <input
              readOnly
              value={url}
              onFocus={(e) => e.target.select()}
              aria-label="View-only link"
              className="input min-w-0 flex-1 text-sm"
            />
            <button onClick={copyLink} className="btn-secondary text-sm" title={copied ? "Copied" : "Copy"}>
              {copied ? <Check className="size-4 animate-pop" aria-hidden /> : <Copy className="icon-nudge" aria-hidden />}
              <span className="sr-only">{copied ? "Copied" : "Copy"}</span>
            </button>
            {canShareSheet && (
              <button onClick={openShareSheet} className="btn-secondary text-sm" title="Send">
                <Share2 className="icon-nudge" aria-hidden />
                <span className="sr-only">Send</span>
              </button>
            )}
          </div>
          <p className="flex items-start gap-1.5 text-xs text-muted">
            <Eye className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            View only: anyone with this link can see the list, but can&apos;t tick or change anything.
          </p>
        </>
      )}
    </div>
  );
}
