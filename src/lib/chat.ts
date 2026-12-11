import { createHash } from "node:crypto";
import mongoose, { type Types } from "mongoose";
import { EVENTS } from "@/lib/channels";
import { jsonError, readJson, readOptionalJson } from "@/lib/http";
import { LIMITS } from "@/lib/limits";
import { activePeople, leavePresence, touchPresence } from "@/lib/presence";
import { folderAudience, getPusher, publishFolderEvent, publishUserEvent } from "@/lib/realtime";
import { cleanAfter, validateChatMessage, validatePresence } from "@/lib/validators";
import { AUTHOR_NAME, ChatMessage, serializeChatMessage, type ChatMessageDoc } from "@/models/ChatMessage";
import { Folder } from "@/models/Folder";
import { findEnabledShareLink, isShareTokenShape } from "@/models/ShareLink";
import type { ChatListResponse, ChatNoticeEvent, PresenceResponse, SessionUser } from "@/types";

// List chat + "who is here", shared by the member routes
// (/api/folders/:id/…) and the guest routes (/api/share/:token/…). The
// routes decide access and who the caller is; everything after that lives
// here so both kinds of caller follow exactly the same rules.

/** Who is calling: a logged-in member or a guest on the share link. */
export interface Chatter {
  /** "u:<userId>" or "g:<hash of guest id>". Never sent to clients. */
  key: string;
  name: string;
  /** Shown to other members in the viewers list; null for guests. */
  email: string | null;
  userId: string | null;
}

export interface ChatFolder {
  _id: Types.ObjectId;
  name: string;
}

export const userChatter = (user: SessionUser): Chatter => ({
  key: `u:${user.id}`,
  name: user.name,
  email: user.email,
  userId: user.id,
});

const asPerson = (me: Chatter) => ({ name: me.name, email: me.email, guest: me.userId === null });

/**
 * A guest is known only by the random id their browser made. It is hashed
 * before use, so the raw id (which lets someone speak as that guest) is
 * never stored; the label ("Guest 3FA2") tells guests apart.
 */
export function guestChatter(guestId: string): Chatter {
  const hash = createHash("sha256").update(guestId).digest("hex");
  return { key: `g:${hash.slice(0, 32)}`, name: `Guest ${hash.slice(0, 4).toUpperCase()}`, email: null, userId: null };
}

/** The list behind an enabled share link (name included, for notices), or null. */
export async function folderForShareToken(token: string): Promise<ChatFolder | null> {
  if (!isShareTokenShape(token)) return null;
  const link = await findEnabledShareLink(token);
  if (!link) return null;
  return Folder.findById(link.folder).select("name").lean<ChatFolder>();
}

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

/** POST …/presence: heartbeat (or { leave: true }) → who is here + newest message time. */
export async function handlePresence(request: Request, folder: ChatFolder, me: Chatter): Promise<Response> {
  const body = await readOptionalJson(request);
  if (body === undefined) return jsonError("Invalid JSON body", 400);
  const result = validatePresence(body);
  if (!result.ok) return jsonError(result.error, 400);

  const folderId = String(folder._id);
  if (result.value.leave) {
    leavePresence(folderId, me.key);
    return new Response(null, { status: 204 });
  }
  if (!touchPresence(folderId, me.key, asPerson(me))) {
    return jsonError("Too many people on this list right now", 429);
  }

  const last = await ChatMessage.findOne({ folder: folder._id }).sort({ createdAt: -1 }).select("createdAt").lean();
  const data: PresenceResponse = {
    // Emails go only to logged-in members (the list's own people), never to link guests.
    people: activePeople(folderId).map((p) => ({
      name: p.name,
      email: me.userId ? p.email : null,
      guest: p.guest,
      me: p.key === me.key,
    })),
    lastMessageAt: last?.createdAt ?? null,
  };
  return Response.json(data, NO_STORE);
}

/** GET …/chat[?after=ISO]: the last messages, or those since `after` (inclusive; clients drop repeats). */
export async function handleChatList(request: Request, folder: ChatFolder, me: Chatter): Promise<Response> {
  const after = cleanAfter(new URL(request.url).searchParams.get("after"));
  if (after === undefined) return jsonError("after must be a date", 400);

  const docs = after
    ? await ChatMessage.find({ folder: folder._id, createdAt: { $gte: after } })
        .sort({ createdAt: 1 })
        .limit(LIMITS.CHAT_HISTORY * 2)
        .populate(AUTHOR_NAME)
        .lean<ChatMessageDoc[]>()
    : (
        await ChatMessage.find({ folder: folder._id })
          .sort({ createdAt: -1 })
          .limit(LIMITS.CHAT_HISTORY)
          .populate(AUTHOR_NAME)
          .lean<ChatMessageDoc[]>()
      ).reverse();

  const data: ChatListResponse = { messages: docs.map((d) => serializeChatMessage(d, me.key)) };
  return Response.json(data, NO_STORE);
}

/**
 * POST …/chat { text, clientId? }: anyone with access can write, even alone on
 * the list (others read it when they open the chat). The message goes live to
 * members on the folder channel, and as a toast notice to every member except
 * the author. A clientId already used by me returns that message (200), so a
 * send retried after going offline never shows up twice.
 */
export async function handleChatPost(
  request: Request,
  folder: ChatFolder,
  me: Chatter,
  socketId?: string
): Promise<Response> {
  const body = await readJson(request);
  if (body === undefined) return jsonError("Invalid JSON body", 400);
  const result = validateChatMessage(body);
  if (!result.ok) return jsonError(result.error, 400);

  const folderId = String(folder._id);
  const { text, clientId } = result.value;
  // Sending counts as being here (the heartbeat may be a few seconds behind).
  touchPresence(folderId, me.key, asPerson(me));

  const sentBefore = () =>
    ChatMessage.findOne({ folder: folder._id, authorKey: me.key, clientId }).populate(AUTHOR_NAME).lean<ChatMessageDoc>();
  if (clientId) {
    const earlier = await sentBefore();
    if (earlier) return Response.json(serializeChatMessage(earlier, me.key));
  }

  let created;
  try {
    created = await ChatMessage.create({
      folder: folder._id,
      ...(me.userId ? { author: me.userId } : { guestName: me.name }),
      authorKey: me.key,
      ...(clientId && { clientId }),
      text,
    });
  } catch (err) {
    // The same retry arrived twice at once: the other one won, answer with it.
    const earlier = clientId && isDuplicateKey(err) ? await sentBefore() : null;
    if (earlier) return Response.json(serializeChatMessage(earlier, me.key));
    throw err;
  }
  await pruneChat(folder._id);
  const author = me.userId ? { _id: new mongoose.Types.ObjectId(me.userId), name: me.name } : null;
  const doc: ChatMessageDoc = { ...created.toObject(), author };

  // Live events are best-effort (never throw); everyone else gets mine = false.
  await publishFolderEvent(folderId, EVENTS.chatMessage, serializeChatMessage(doc, null), socketId);
  const notice: ChatNoticeEvent = {
    id: String(created._id),
    folderId,
    folderName: folder.name,
    authorName: me.name,
    text: noticeText(text),
    createdAt: created.createdAt,
  };
  if (getPusher()) {
    const audience = (await folderAudience(folder._id)).filter((id) => id !== me.userId);
    await publishUserEvent(audience, EVENTS.chatNotice, notice);
  }

  return Response.json(serializeChatMessage(doc, me.key), { status: 201 });
}

/**
 * Keeps only a list's newest CHAT_MESSAGES_PER_FOLDER messages, so one busy
 * list can't grow without end. Runs after each new message (usually deletes one).
 */
export async function pruneChat(folderId: Types.ObjectId): Promise<void> {
  const old = await ChatMessage.find({ folder: folderId })
    .sort({ createdAt: -1, _id: -1 })
    .skip(LIMITS.CHAT_MESSAGES_PER_FOLDER)
    .select("_id")
    .lean();
  if (old.length) await ChatMessage.deleteMany({ _id: { $in: old.map((m) => m._id) } });
}

function isDuplicateKey(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && err.code === 11000;
}

/** The start of a message, for toasts. */
export function noticeText(text: string): string {
  const oneLine = text.replace(/\s+/g, " ");
  return oneLine.length > 120 ? `${oneLine.slice(0, 117)}…` : oneLine;
}
