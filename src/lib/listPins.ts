import type { Types } from "mongoose";
import { LIMITS } from "@/lib/limits";
import { ListPin, type ListPinKind } from "@/models/ListPin";
import type { ListPinsResponse } from "@/types";

// Pins inside a list (items and groups), per user. See models/ListPin.ts.

/** What `userId` pinned in this list. */
export async function getListPins(userId: string, folderId: Types.ObjectId): Promise<ListPinsResponse> {
  const pins = await ListPin.find({ user: userId, folder: folderId }).select("kind key").lean();
  return {
    items: pins.filter((p) => p.kind === "item").map((p) => p.key),
    groups: pins.filter((p) => p.kind === "group").map((p) => p.key),
  };
}

/** Pins or unpins one thing. False when pinning would go over the per-list cap. */
export async function setListPin(
  userId: string,
  folderId: Types.ObjectId,
  kind: ListPinKind,
  key: string,
  pinned: boolean
): Promise<boolean> {
  const filter = { user: userId, folder: folderId, kind, key };
  if (!pinned) {
    await ListPin.deleteOne(filter);
    return true;
  }
  if (await ListPin.exists(filter)) return true;
  if ((await ListPin.countDocuments({ user: userId, folder: folderId })) >= LIMITS.LIST_PINS_PER_LIST) return false;
  // Upsert: two taps at once still make one pin.
  await ListPin.updateOne(filter, { $setOnInsert: filter }, { upsert: true });
  return true;
}

/**
 * A group was renamed (or merged into another, or ungrouped with `to: null`):
 * everyone's pin of the old name follows it.
 */
export async function moveGroupPins(folderId: Types.ObjectId, from: string, to: string | null): Promise<void> {
  const old = { folder: folderId, kind: "group" as const, key: from };
  if (to === null || to === from) {
    if (to === null) await ListPin.deleteMany(old);
    return;
  }
  // Someone who pinned both keeps one pin of `to`.
  const pins = await ListPin.find(old).select("user").lean();
  for (const pin of pins) {
    const target = { user: pin.user, folder: folderId, kind: "group" as const, key: to };
    await ListPin.updateOne(target, { $setOnInsert: target }, { upsert: true });
  }
  await ListPin.deleteMany(old);
}
