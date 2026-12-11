"use client";

// Chat for one list: a round button in the bottom-right corner and a panel.
// Members (logged in) and guests on the share link can both use it.
//
// - Anyone with access can write, even alone on the list: whoever opens the
//   chat later sees the messages. "Who is here" comes from usePresence.
// - Messages: history loads when the panel opens, then new ones arrive live
//   (members, via Pusher) and by a short poll (everyone, so guests and
//   Pusher-less setups work too). Repeats are dropped by id. Refresh reloads it all.
// - Offline: the last messages are kept on this device (lib/offlineChat), so
//   the chat opens without internet. What I write goes to an outbox first and
//   is sent in order when online; a retry never posts twice (clientId).
// - While the panel is closed, a dot shows there are unread messages.
//   On the list page itself there are no toasts (see ChatToasts).

import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Clock, LoaderCircle, MessageCircle, RefreshCw, SendHorizontal, Users, WifiOff, X } from "lucide-react";
import Avatar from "@/components/Avatar";
import ErrorText from "@/components/ErrorText";
import { useChannel } from "@/hooks/useChannel";
import { useMe } from "@/hooks/useMe";
import { useOfflineVersion } from "@/hooks/useOfflineVersion";
import { useOnline } from "@/hooks/useOnline";
import type { Presence } from "@/hooks/usePresence";
import { ApiError, apiFetch } from "@/lib/apiClient";
import { EVENTS, folderChannel } from "@/lib/channels";
import { LIMITS } from "@/lib/limits";
import {
  flushChatOutbox,
  getCachedChat,
  getChatOutbox,
  queueChatMessage,
  saveCachedChat,
  type ChatSendOutcome,
  type QueuedChatMessage,
} from "@/lib/offlineChat";
import type { ChatListResponse, ChatMessageDTO } from "@/types";

const POLL_MS = 4_000;
/** How often unsent messages are retried while online (sending also tries at once). */
const OUTBOX_RETRY_MS = 10_000;

interface ListChatProps {
  /** API base: /api/folders/<id> for members, /api/share/<token> for guests. */
  base: string;
  /** The list id for live messages (members only); null for guests, who poll. */
  folderId: string | null;
  /** Who is here, shared with the viewers pill (see usePresence). */
  presence: Presence;
}

const time = (d: string | Date) => new Date(d).getTime();

/** Adds messages, dropping repeats, oldest first. */
function merge(prev: ChatMessageDTO[], incoming: ChatMessageDTO[]): ChatMessageDTO[] {
  const byId = new Map(prev.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, { ...m, mine: m.mine || (byId.get(m.id)?.mine ?? false) });
  return [...byId.values()].sort((a, b) => time(a.createdAt) - time(b.createdAt));
}

/** Last time I saw this list's chat, so a reload doesn't show old messages as unread. */
function readSeen(base: string): number {
  try {
    return Number(localStorage.getItem(`listy:chat-seen:${base}`)) || 0;
  } catch {
    return 0;
  }
}
function writeSeen(base: string, at: number) {
  try {
    localStorage.setItem(`listy:chat-seen:${base}`, String(at));
  } catch {}
}

export default function ListChat({ base, folderId, presence }: ListChatProps) {
  const online = useOnline();
  const me = useMe();
  const { people, headers: guestHeaders, refresh: heartbeat } = presence;
  // Newest message: from the heartbeat, or sooner from a live event.
  const [liveLastAt, setLiveLastAt] = useState(0);
  const lastMessageAt = Math.max(presence.lastMessageAt, liveLastAt);
  const [seenAt, setSeenAt] = useState(() => readSeen(base));
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Only one outbox send at a time in this tab (other tabs are safe: clientId).
  const flushing = useRef(false);

  // Messages written offline, re-read whenever the offline store changes (-1: not readable yet).
  const offlineVersion = useOfflineVersion();
  const outbox: QueuedChatMessage[] = offlineVersion < 0 ? [] : getChatOutbox(base);
  const unread = !open && lastMessageAt > seenAt;

  const call = useCallback(
    <T,>(path: string, init: RequestInit = {}) =>
      apiFetch<T>(`${base}${path}`, { ...init, headers: { ...guestHeaders, ...init.headers } }),
    [base, guestHeaders]
  );

  const newest = messages.at(-1)?.createdAt ?? null;

  // Fetch messages: all recent ones the first time (or on Refresh), then only newer ones.
  // `loaded` means the server answered at least once; cached messages alone don't count.
  const fetchMessages = useCallback(
    (all = false) => {
      const after = newest && loaded && !all ? `?after=${encodeURIComponent(new Date(newest).toISOString())}` : "";
      return call<ChatListResponse>(`/chat${after}`).then(({ messages: got }) => {
        setMessages((prev) => merge(prev, got));
        setLoaded(true);
      });
    },
    [call, newest, loaded]
  );

  // Keep the newest messages on this device, for opening the chat offline.
  useEffect(() => {
    if (loaded) saveCachedChat(base, messages);
  }, [loaded, base, messages]);

  // Sends what's waiting in the outbox, in order. Network trouble keeps it for later.
  const flushOutbox = useCallback(async () => {
    if (flushing.current || !navigator.onLine) return;
    flushing.current = true;
    try {
      const { sent, errors } = await flushChatOutbox(base, async (m): Promise<ChatSendOutcome> => {
        try {
          const message = await call<ChatMessageDTO>("/chat", {
            method: "POST",
            body: JSON.stringify({ text: m.text, clientId: m.clientId }),
          });
          return { kind: "sent", message };
        } catch (err) {
          // 4xx (except too many requests) won't change by retrying: drop it and say why.
          if (err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 429) {
            return { kind: "refused", error: err.message };
          }
          return { kind: "retry" };
        }
      });
      if (sent.length) setMessages((prev) => merge(prev, sent));
      if (errors.length) setError(`A message couldn't be sent: ${errors[0]}`);
    } finally {
      flushing.current = false;
    }
  }, [base, call]);

  // Back online (or the list opened with messages waiting): send them, then keep retrying.
  const hasOutbox = outbox.length > 0;
  useEffect(() => {
    if (!online || !hasOutbox) return;
    void flushOutbox();
    const timer = setInterval(() => void flushOutbox(), OUTBOX_RETRY_MS);
    return () => clearInterval(timer);
  }, [online, hasOutbox, flushOutbox]);

  // While the panel is open: load, then poll (guests have no live channel).
  useEffect(() => {
    if (!open || !online) return;
    const poll = () => document.visibilityState === "visible" && fetchMessages().catch(() => {});
    poll();
    const timer = setInterval(poll, POLL_MS);
    return () => clearInterval(timer);
    // fetchMessages changes with every new message; restarting the poll each time is fine.
  }, [open, online, fetchMessages]);

  // Members: new messages instantly. Our own tab never gets its own event back.
  useChannel(folderId ? folderChannel(folderId) : null, {
    [EVENTS.chatMessage]: (data) => {
      const msg = data as ChatMessageDTO;
      const mine = Boolean(me && msg.authorId === me.id);
      setLiveLastAt((t) => Math.max(t, time(msg.createdAt)));
      if (open) setMessages((prev) => merge(prev, [{ ...msg, mine }]));
    },
  });

  const latestAt = Math.max(lastMessageAt, newest ? time(newest) : 0);

  // While the panel is open everything counts as read (remembered for reloads).
  useEffect(() => {
    if (open && latestAt) writeSeen(base, latestAt);
  }, [open, latestAt, base]);

  function close() {
    setSeenAt((s) => Math.max(s, latestAt));
    setOpen(false);
  }

  // Keep the newest message in view.
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages.length, open]);

  function toggleOpen() {
    if (open) return close();
    // Show what this device saw last straight away (also offline); the server's answer follows.
    setMessages((prev) => merge(prev, getCachedChat(base)));
    setOpen(true);
    setTimeout(() => inputRef.current?.focus(), 50);
  }

  /** Refresh: reload the whole history, who is here, and retry anything unsent. */
  async function refresh() {
    if (refreshing) return;
    if (!navigator.onLine) return setError("You're offline. Refresh when you're back online.");
    setRefreshing(true);
    setError("");
    try {
      heartbeat();
      await flushOutbox();
      await fetchMessages(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load messages");
    } finally {
      setRefreshing(false);
    }
  }

  // Never awaited by the UI: the message goes to the outbox at once and is sent in the background.
  function send(e?: FormEvent) {
    e?.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setError("");
    if (!queueChatMessage(base, text)) {
      setError("Too many messages waiting to be sent. Try again when you're back online.");
      return;
    }
    setDraft("");
    inputRef.current?.focus();
    void flushOutbox();
  }

  // Enter sends, Shift+Enter makes a new line.
  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
    if (e.key === "Escape") close();
  }

  const others = people.filter((p) => !p.me);

  return (
    <>
      {open && (
        <section
          className="fixed inset-x-2 bottom-20 z-40 flex h-[min(30rem,70dvh)] animate-fade-up flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-2xl sm:inset-x-auto sm:right-4 sm:w-96"
          aria-label="List chat"
        >
          <header className="flex items-center gap-2 border-b border-border px-3 py-2">
            <MessageCircle className="size-4 shrink-0 text-accent" aria-hidden />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-semibold">List chat</h2>
              <p className="truncate text-xs text-muted" title={others.map((p) => p.name).join(", ")}>
                {!online
                  ? "Offline"
                  : others.length === 0
                    ? "Only you here · others see it when they open the chat"
                    : `Here: ${others.map((p) => p.name).join(", ")}`}
              </p>
            </div>
            <button
              onClick={() => void refresh()}
              disabled={refreshing || !online}
              className="btn-ghost px-2 py-1 disabled:opacity-50"
              title="Refresh chat"
            >
              <RefreshCw className={`size-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden />
              <span className="sr-only">Refresh chat</span>
            </button>
            <button onClick={close} className="btn-ghost px-2 py-1" title="Close chat">
              <X className="icon-nudge" aria-hidden />
              <span className="sr-only">Close chat</span>
            </button>
          </header>

          <div ref={listRef} className="flex flex-1 flex-col gap-3 overflow-y-auto px-3 py-3" aria-live="polite">
            {!loaded && online && messages.length === 0 && (
              <LoaderCircle className="mx-auto size-5 animate-spin text-muted" aria-hidden />
            )}
            {(loaded || !online) && messages.length === 0 && outbox.length === 0 && (
              <p className="m-auto text-center text-sm text-muted">
                {loaded ? "No messages yet. Say hi!" : "No saved messages on this device yet."}
              </p>
            )}
            {messages.map((m) => (
              <div key={m.id} className={`flex items-end gap-2 ${m.mine ? "flex-row-reverse" : ""}`}>
                <Avatar name={m.authorName} size="sm" variant={m.mine ? "primary" : "accent"} />
                <div className={`max-w-[80%] ${m.mine ? "text-right" : ""}`}>
                  <p className="mb-0.5 text-xs text-muted">
                    {m.mine ? "You" : m.authorName} ·{" "}
                    {new Date(m.createdAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
                  </p>
                  <p
                    className={`rounded-lg px-3 py-2 text-left text-sm whitespace-pre-wrap wrap-break-word ${
                      m.mine ? "bg-primary/15 text-fg" : "bg-surface-2 text-fg"
                    }`}
                  >
                    {m.text}
                  </p>
                </div>
              </div>
            ))}
            {outbox.map((m) => (
              <div key={m.clientId} className="flex flex-row-reverse items-end gap-2 opacity-70">
                <Avatar name={me?.name ?? "You"} size="sm" variant="primary" />
                <div className="max-w-[80%] text-right">
                  <p className="mb-0.5 flex items-center justify-end gap-1 text-xs text-muted">
                    <Clock className="size-3" aria-hidden />
                    {online ? "Sending…" : "Waiting for internet"}
                  </p>
                  <p className="rounded-lg bg-primary/15 px-3 py-2 text-left text-sm whitespace-pre-wrap wrap-break-word text-fg">
                    {m.text}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={send} className="flex flex-col gap-2 border-t border-border p-2">
            {!online && (
              <p className="flex items-center gap-1.5 text-xs text-primary">
                <WifiOff className="size-3.5" aria-hidden />
                You&apos;re offline. Messages you write are sent when you&apos;re back.
              </p>
            )}
            <ErrorText message={error} />
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={onKeyDown}
                rows={1}
                maxLength={LIMITS.CHAT_MESSAGE_MAX}
                placeholder="Write a message…"
                aria-label="Message"
                className="input max-h-28 min-h-10 flex-1 resize-none py-2 text-sm disabled:opacity-60"
              />
              <button className="btn-primary px-3" disabled={!draft.trim()} title="Send">
                <SendHorizontal className="icon-nudge" aria-hidden />
                <span className="sr-only">Send</span>
              </button>
            </div>
          </form>
        </section>
      )}

      <button
        onClick={toggleOpen}
        className={`fixed right-4 bottom-4 z-40 flex size-14 items-center justify-center rounded-full shadow-lg transition-transform hover:scale-105 ${
          online || open ? "bg-primary text-on-primary" : "border border-border bg-surface-2 text-muted"
        }`}
        aria-expanded={open}
        title={
          !online
            ? "Chat (offline: saved messages, sent when you're back)"
            : others.length === 0
              ? "Chat: leave a message for this list"
              : `Chat with ${others.length} ${others.length === 1 ? "person" : "people"} here`
        }
      >
        {open ? <X className="size-6" aria-hidden /> : <MessageCircle className="size-6" aria-hidden />}
        <span className="sr-only">{open ? "Close chat" : "Open chat"}</span>
        {/* How many people are here (me included). */}
        {online && people.length > 0 && (
          <span className="absolute -top-1 -left-1 flex items-center gap-0.5 rounded-full border border-border bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-accent">
            <Users className="size-3" aria-hidden />
            {people.length}
          </span>
        )}
        {unread && (
          <span className="absolute -top-0.5 -right-0.5 size-3.5 animate-pop rounded-full border-2 border-bg bg-accent">
            <span className="sr-only">New messages</span>
          </span>
        )}
      </button>
    </>
  );
}
