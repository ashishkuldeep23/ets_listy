// List chat on this device: the last messages seen (so the chat opens with no
// internet) and an outbox of messages written offline, sent in order once
// back online. Keys share the offline prefix, so logout (clearOfflineLists)
// and another account logging in (claimOfflineData) wipe them too.
// Keyed by the chat's API base (/api/folders/<id> or /api/share/<token>).

import { LIMITS } from "@/lib/limits";
import { browserStorage, notifyChanged, type KeyValueStore } from "@/lib/offlineStore";
import type { ChatMessageDTO } from "@/types";

const PREFIX = "listy:offline:chat:";
/** At most this many unsent messages per list, so a stuck outbox can't grow forever. */
export const CHAT_OUTBOX_MAX = 50;

/** A message written offline, waiting to be sent. */
export interface QueuedChatMessage {
  clientId: string;
  text: string;
  queuedAt: string;
}

type Storage = KeyValueStore | null;

const cacheKey = (base: string) => `${PREFIX}msgs:${base}`;
const outboxKey = (base: string) => `${PREFIX}outbox:${base}`;

function readArray(storage: Storage, key: string): unknown[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(key) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function write(storage: Storage, key: string, value: unknown[]) {
  try {
    if (value.length === 0) storage?.removeItem(key);
    else storage?.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: chat still works online, just not offline.
  }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

// Stored data is a trust boundary (old versions, other tabs): keep only well-formed entries.
function isMessage(v: unknown): v is ChatMessageDTO {
  return (
    isObject(v) &&
    typeof v.id === "string" &&
    typeof v.folderId === "string" &&
    typeof v.text === "string" &&
    typeof v.authorName === "string" &&
    (v.authorId === null || typeof v.authorId === "string") &&
    typeof v.mine === "boolean" &&
    typeof v.createdAt === "string"
  );
}

function isQueued(v: unknown): v is QueuedChatMessage {
  return isObject(v) && typeof v.clientId === "string" && typeof v.text === "string" && typeof v.queuedAt === "string";
}

/** The last messages saved for this chat (oldest first). */
export function getCachedChat(base: string, storage: Storage = browserStorage()): ChatMessageDTO[] {
  return readArray(storage, cacheKey(base)).filter(isMessage);
}

/** Saves the newest messages (as many as the chat loads when it opens). */
export function saveCachedChat(base: string, messages: readonly ChatMessageDTO[], storage: Storage = browserStorage()) {
  const recent = messages.slice(-LIMITS.CHAT_HISTORY).map((m) => ({ ...m, createdAt: new Date(m.createdAt).toISOString() }));
  write(storage, cacheKey(base), recent);
}

/** Messages written offline, oldest first. */
export function getChatOutbox(base: string, storage: Storage = browserStorage()): QueuedChatMessage[] {
  return readArray(storage, outboxKey(base)).filter(isQueued);
}

/** Queues a message; false when the outbox is full. */
export function queueChatMessage(
  base: string,
  text: string,
  storage: Storage = browserStorage(),
  clientId: string = newChatClientId()
): boolean {
  const outbox = getChatOutbox(base, storage);
  if (outbox.length >= CHAT_OUTBOX_MAX) return false;
  write(storage, outboxKey(base), [...outbox, { clientId, text, queuedAt: new Date().toISOString() }]);
  notifyChanged();
  return true;
}

export function removeQueuedChatMessage(base: string, clientId: string, storage: Storage = browserStorage()) {
  write(
    storage,
    outboxKey(base),
    getChatOutbox(base, storage).filter((m) => m.clientId !== clientId)
  );
  notifyChanged();
}

/** 24 random bytes → 32 URL-safe characters, the shape the chat route accepts. */
export function newChatClientId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** What happened to one send attempt. */
export type ChatSendOutcome =
  | { kind: "sent"; message: ChatMessageDTO }
  /** The server refused it (no access, too long…): it won't ever go, so drop it. */
  | { kind: "refused"; error: string }
  /** No internet, or a server hiccup: keep it and try again later. */
  | { kind: "retry" };

/**
 * Sends the outbox in order (so the chat reads in the order it was written).
 * Stops at the first message that must wait, so later ones don't jump ahead.
 * Returns the messages sent and the errors of refused ones.
 */
export async function flushChatOutbox(
  base: string,
  send: (m: QueuedChatMessage) => Promise<ChatSendOutcome>,
  storage: Storage = browserStorage()
): Promise<{ sent: ChatMessageDTO[]; errors: string[] }> {
  const sent: ChatMessageDTO[] = [];
  const errors: string[] = [];
  for (const queued of getChatOutbox(base, storage)) {
    const outcome = await send(queued);
    if (outcome.kind === "retry") break;
    removeQueuedChatMessage(base, queued.clientId, storage);
    if (outcome.kind === "sent") sent.push(outcome.message);
    else errors.push(outcome.error);
  }
  return { sent, errors };
}
