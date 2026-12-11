import mongoose from "mongoose";
import { requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { jsonError, serverError } from "@/lib/http";
import { canHandleEntry, purgeEntries } from "@/lib/trash";
import { TrashEntry } from "@/models/TrashEntry";

type Ctx = RouteContext<"/api/trash/[id]">;

// DELETE /api/trash/:id: deletes one Trash entry for good.
// A list: its owner only. An item: anyone who can edit its list.
// Anything else is 404, so entries of other people's lists stay unknown.
export async function DELETE(request: Request, ctx: Ctx): Promise<Response> {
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

    await purgeEntries([entry]);
    return new Response(null, { status: 204 });
  } catch (err) {
    return serverError(err);
  }
}
