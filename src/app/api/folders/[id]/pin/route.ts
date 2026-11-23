import { getFolderAccess } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { jsonError, serverError } from "@/lib/http";
import { LIMITS } from "@/lib/limits";
import { User } from "@/models/User";
import type { PinResponse } from "@/types";

type Ctx = RouteContext<"/api/folders/[id]/pin">;

// Pin / unpin a list for MYSELF. Pins are per user (kept on my User row), so
// anyone who can see a list may pin it, even view-only, without changing it
// for the owner or other members.

const NOT_FOUND = "List not found";

// PUT /api/folders/:id/pin → { pinned: true }
export async function PUT(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const user = await requireUser(request);
    if (user instanceof Response) return user;

    const { id } = await ctx.params;
    const access = await getFolderAccess(user.id, id);
    if (!access) return jsonError(NOT_FOUND, 404);

    // The size check is in the filter, so two pins at once can't go over the cap.
    const updated = await User.updateOne(
      { _id: user.id, [`pinnedFolders.${LIMITS.PINS_PER_USER - 1}`]: { $exists: false } },
      { $addToSet: { pinnedFolders: access.folder._id } }
    );
    if (updated.matchedCount === 0) {
      // Full, unless this list is already one of the pins.
      const already = await User.exists({ _id: user.id, pinnedFolders: access.folder._id });
      if (!already) return jsonError(`You can pin at most ${LIMITS.PINS_PER_USER} lists`, 400);
    }
    const body: PinResponse = { pinned: true };
    return Response.json(body);
  } catch (err) {
    return serverError(err);
  }
}

// DELETE /api/folders/:id/pin → { pinned: false }
export async function DELETE(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const user = await requireUser(request);
    if (user instanceof Response) return user;

    const { id } = await ctx.params;
    const access = await getFolderAccess(user.id, id);
    if (!access) return jsonError(NOT_FOUND, 404);

    await User.updateOne({ _id: user.id }, { $pull: { pinnedFolders: access.folder._id } });
    const body: PinResponse = { pinned: false };
    return Response.json(body);
  } catch (err) {
    return serverError(err);
  }
}
