import { requireUser } from "@/lib/auth";
import { getFolderAccess } from "@/lib/access";
import { getOrCreateViewLink } from "@/lib/shares";
import { jsonError, serverError } from "@/lib/http";
import type { ViewLinkResponse } from "@/types";

// POST /api/folders/:id/share-link/view → { url }: the list's view-only link.
// Any member may ask (not just the owner), so people invited to a list can pass
// on a read-only link. It never carries tick/edit rights (see ShareLink), and it
// is a 403 while the owner has link sharing turned off. POST because the first
// call creates the link.

type Ctx = RouteContext<"/api/folders/[id]/share-link/view">;

export async function POST(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const user = await requireUser(request);
    if (user instanceof Response) return user;

    const { id } = await ctx.params;
    const access = await getFolderAccess(user.id, id);
    if (!access) return jsonError("List not found", 404);

    const result = await getOrCreateViewLink(access.folder._id, new URL(request.url).origin);
    if (!result.ok) return jsonError("The owner has turned off link sharing for this list", 403);
    const body: ViewLinkResponse = { url: result.url };
    return Response.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return serverError(err);
  }
}
