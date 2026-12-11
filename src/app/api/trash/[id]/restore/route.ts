import mongoose from "mongoose";
import { requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { jsonError, serverError } from "@/lib/http";
import { getSocketId } from "@/lib/realtime";
import { canHandleEntry, restoreItem, restoreList } from "@/lib/trash";
import { TrashEntry } from "@/models/TrashEntry";

type Ctx = RouteContext<"/api/trash/[id]/restore">;

// POST /api/trash/:id/restore → { kind, listId }: puts a deleted list or item back.
// Same rules as deleting it for good (see ../route.ts). 409 when the name is taken meanwhile.
export async function POST(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const user = await requireUser(request);
    if (user instanceof Response) return user;

    const { id } = await ctx.params;
    if (!mongoose.isValidObjectId(id)) return jsonError("Not found in Trash", 404);
    await connectDB();
    const entry = await TrashEntry.findOne({ _id: id, expiresAt: { $gt: new Date() } })
      .select("kind owner folder")
      .lean();
    if (!entry || !(await canHandleEntry(user.id, entry))) return jsonError("Not found in Trash", 404);

    const result = entry.kind === "list" ? await restoreList(entry._id) : await restoreItem(entry._id, getSocketId(request));
    if (!result.ok) return jsonError(result.error, result.status);
    return Response.json(result.value);
  } catch (err) {
    return serverError(err);
  }
}
