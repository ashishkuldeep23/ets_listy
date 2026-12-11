import { getFolderAccess } from "@/lib/access";
import { requireUser } from "@/lib/auth";
import { jsonError, readJson, serverError } from "@/lib/http";
import { LIMITS } from "@/lib/limits";
import { getListPins, setListPin } from "@/lib/listPins";
import { validateListPin } from "@/lib/validators";
import { Item } from "@/models/Item";
import type { ListPinsResponse } from "@/types";

type Ctx = RouteContext<"/api/folders/[id]/pins">;

// Items and groups I pinned inside a list. Pins are mine only (like list pins
// on the home page), so any member may pin, even view-only, without changing
// the list for anyone else.

const NOT_FOUND = "List not found";

// GET /api/folders/:id/pins → { items: [ids], groups: [names] }
export async function GET(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const user = await requireUser(request);
    if (user instanceof Response) return user;

    const { id } = await ctx.params;
    const access = await getFolderAccess(user.id, id);
    if (!access) return jsonError(NOT_FOUND, 404);

    const body: ListPinsResponse = await getListPins(user.id, access.folder._id);
    return Response.json(body);
  } catch (err) {
    return serverError(err);
  }
}

// POST /api/folders/:id/pins: { item, pinned } or { group, pinned } → my pins in this list.
export async function POST(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const user = await requireUser(request);
    if (user instanceof Response) return user;

    const body = await readJson(request);
    if (body === undefined) return jsonError("Invalid JSON body", 400);
    const result = validateListPin(body);
    if (!result.ok) return jsonError(result.error, 400);
    const { kind, key, pinned } = result.value;

    const { id } = await ctx.params;
    const access = await getFolderAccess(user.id, id);
    if (!access) return jsonError(NOT_FOUND, 404);

    // Only pin what is in this list (unpinning something gone is fine).
    if (pinned) {
      const exists =
        kind === "item"
          ? await Item.exists({ _id: key, folder: access.folder._id })
          : await Item.exists({ folder: access.folder._id, group: key });
      if (!exists) return jsonError(kind === "item" ? "Item not found" : "Group not found", 404);
    }
    if (!(await setListPin(user.id, access.folder._id, kind, key, pinned))) {
      return jsonError(`You can pin at most ${LIMITS.LIST_PINS_PER_LIST} things in one list`, 400);
    }
    const res: ListPinsResponse = await getListPins(user.id, access.folder._id);
    return Response.json(res);
  } catch (err) {
    return serverError(err);
  }
}
