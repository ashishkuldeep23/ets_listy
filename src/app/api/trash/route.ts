import mongoose from "mongoose";
import { requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { jsonError, serverError } from "@/lib/http";
import { LIMITS } from "@/lib/limits";
import { purgeEntries, visibleTrashFilter } from "@/lib/trash";
import { DELETED_BY_NAME, TrashEntry, serializeTrashEntry, type TrashEntryDoc } from "@/models/TrashEntry";
import type { TrashListResponse } from "@/types";

// Trash: my deleted lists, and deleted items of lists I can edit (lib/trash.ts).
// ?list=<id> narrows both to one list.

/** The optional ?list= filter: undefined = all, null = not a valid id. */
function listParam(request: Request): mongoose.Types.ObjectId | undefined | null {
  const list = new URL(request.url).searchParams.get("list");
  if (list === null) return undefined;
  return mongoose.isValidObjectId(list) ? new mongoose.Types.ObjectId(list) : null;
}

// GET /api/trash?list= → { entries } (newest first)
export async function GET(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    if (user instanceof Response) return user;
    const list = listParam(request);
    if (list === null) return jsonError("list is not valid", 400);

    await connectDB();
    const filter = await visibleTrashFilter(user.id);
    const entries = await TrashEntry.find({ ...filter, ...(list && { folder: list }) })
      .sort({ deletedAt: -1 })
      .limit(LIMITS.TRASH_LIST)
      .populate(DELETED_BY_NAME)
      .lean<TrashEntryDoc[]>();
    const body: TrashListResponse = { entries: entries.map(serializeTrashEntry) };
    return Response.json(body);
  } catch (err) {
    return serverError(err);
  }
}

// DELETE /api/trash?list= → { deleted }: empties my Trash (everything I can see in it) for good.
export async function DELETE(request: Request): Promise<Response> {
  try {
    const user = await requireUser(request);
    if (user instanceof Response) return user;
    const list = listParam(request);
    if (list === null) return jsonError("list is not valid", 400);

    await connectDB();
    const filter = await visibleTrashFilter(user.id);
    const entries = await TrashEntry.find({ ...filter, ...(list && { folder: list }) })
      .select("kind folder")
      .lean();
    const deleted = await purgeEntries(entries.map(({ _id, kind, folder }) => ({ _id, kind, folder })));
    return Response.json({ deleted });
  } catch (err) {
    return serverError(err);
  }
}
