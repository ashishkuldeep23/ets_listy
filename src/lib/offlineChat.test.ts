import { describe, expect, it } from "vitest";
import { MemoryStorage } from "@/test/memoryStorage";
import { LIMITS } from "@/lib/limits";
import { CHAT_CLIENT_ID_RE } from "@/lib/constants";
import {
  CHAT_OUTBOX_MAX,
  flushChatOutbox,
  getCachedChat,
  getChatOutbox,
  newChatClientId,
  queueChatMessage,
  saveCachedChat,
  type ChatSendOutcome,
} from "@/lib/offlineChat";
import { clearOfflineLists } from "@/lib/offlineLists";
import type { ChatMessageDTO } from "@/types";

const BASE = "/api/folders/abc";

const msg = (n: number, extra: Partial<ChatMessageDTO> = {}): ChatMessageDTO => ({
  id: `m${n}`,
  folderId: "abc",
  text: `message ${n}`,
  authorName: "Asha",
  authorId: "u1",
  mine: false,
  createdAt: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString(),
  ...extra,
});

describe("chat cache", () => {
  it("keeps the newest messages per list, and drops malformed ones", () => {
    const storage = new MemoryStorage();
    const many = Array.from({ length: LIMITS.CHAT_HISTORY + 5 }, (_, i) => msg(i));
    saveCachedChat(BASE, many, storage);
    const cached = getCachedChat(BASE, storage);
    expect(cached).toHaveLength(LIMITS.CHAT_HISTORY);
    expect(cached.at(-1)?.id).toBe(`m${LIMITS.CHAT_HISTORY + 4}`);
    expect(getCachedChat("/api/folders/other", storage)).toEqual([]);

    storage.setItem(`listy:offline:chat:msgs:${BASE}`, JSON.stringify([msg(1), { id: 5 }, "junk"]));
    expect(getCachedChat(BASE, storage).map((m) => m.id)).toEqual(["m1"]);
    storage.setItem(`listy:offline:chat:msgs:${BASE}`, "{not json");
    expect(getCachedChat(BASE, storage)).toEqual([]);
  });

  it("stores Date createdAt as a string", () => {
    const storage = new MemoryStorage();
    saveCachedChat(BASE, [msg(1, { createdAt: new Date(Date.UTC(2026, 0, 1)) })], storage);
    expect(getCachedChat(BASE, storage)[0]?.createdAt).toBe("2026-01-01T00:00:00.000Z");
  });

  it("is wiped with the other offline data on logout", () => {
    const storage = new MemoryStorage();
    saveCachedChat(BASE, [msg(1)], storage);
    queueChatMessage(BASE, "hi", storage);
    clearOfflineLists(storage);
    expect(storage.length).toBe(0);
  });
});

describe("chat outbox", () => {
  it("queues in order with valid client ids, up to a cap", () => {
    const storage = new MemoryStorage();
    expect(queueChatMessage(BASE, "one", storage)).toBe(true);
    expect(queueChatMessage(BASE, "two", storage)).toBe(true);
    const outbox = getChatOutbox(BASE, storage);
    expect(outbox.map((m) => m.text)).toEqual(["one", "two"]);
    for (const m of outbox) expect(CHAT_CLIENT_ID_RE.test(m.clientId)).toBe(true);
    expect(outbox[0]?.clientId).not.toBe(outbox[1]?.clientId);

    for (let i = 2; i < CHAT_OUTBOX_MAX; i++) queueChatMessage(BASE, `m${i}`, storage);
    expect(queueChatMessage(BASE, "too many", storage)).toBe(false);
    expect(getChatOutbox(BASE, storage)).toHaveLength(CHAT_OUTBOX_MAX);
  });

  it("sends in order, drops refused ones, and stops at the first that must wait", async () => {
    const storage = new MemoryStorage();
    for (const t of ["a", "bad", "b", "offline", "c"]) queueChatMessage(BASE, t, storage);
    const tried: string[] = [];
    const result = await flushChatOutbox(
      BASE,
      async (m): Promise<ChatSendOutcome> => {
        tried.push(m.text);
        if (m.text === "bad") return { kind: "refused", error: "message is empty" };
        if (m.text === "offline") return { kind: "retry" };
        return { kind: "sent", message: msg(tried.length, { text: m.text, mine: true }) };
      },
      storage
    );
    expect(tried).toEqual(["a", "bad", "b", "offline"]);
    expect(result.sent.map((m) => m.text)).toEqual(["a", "b"]);
    expect(result.errors).toEqual(["message is empty"]);
    // "offline" waits, and "c" stays behind it.
    expect(getChatOutbox(BASE, storage).map((m) => m.text)).toEqual(["offline", "c"]);
  });

  it("keeps the same client id across retries", async () => {
    const storage = new MemoryStorage();
    queueChatMessage(BASE, "hi", storage);
    const ids: string[] = [];
    const retry = async (m: { clientId: string }): Promise<ChatSendOutcome> => {
      ids.push(m.clientId);
      return { kind: "retry" };
    };
    await flushChatOutbox(BASE, retry, storage);
    await flushChatOutbox(BASE, retry, storage);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });

  it("makes URL-safe 32-character ids", () => {
    const ids = new Set(Array.from({ length: 100 }, newChatClientId));
    expect(ids.size).toBe(100);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{32}$/);
  });
});
