import mongoose from "mongoose";
import { requireUser } from "@/lib/auth";
import { getFolderAccess } from "@/lib/access";
import { completeFolderIfAllDone, existingGroupName, toItemUpdate } from "@/lib/items";
import { getSocketId, publishFolderEvent, publishFolderProgress } from "@/lib/realtime";
import { EVENTS } from "@/lib/channels";
import { itemExistsMessage, itemNameTaken } from "@/lib/duplicates";
import { validateUpdateItem, withPriceUnitRule } from "@/lib/validators";
import { serializeFolder } from "@/models/Folder";
import { jsonError, readJson, serverError } from "@/lib/http";
import { Item, DONE_BY_NAME, serializeItem, type ItemDoc } from "@/models/Item";

// Edit or delete one item. Both need canEdit on the folder, and the item
// must belong to the folder in the URL (otherwise 404).

type Ctx = RouteContext<"/api/folders/[id]/items/[itemId]">;

const NOT_FOUND = "Item not found";

// PATCH /api/folders/:id/items/:itemId: any of { name, category, price, priceUnit, quantity, description, url, group, checklist };
// null clears a field. checklist: false also unticks the item.
export async function PATCH(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const user = await requireUser(request);
    if (user instanceof Response) return user;

    const { id, itemId } = await ctx.params;
    const access = await getFolderAccess(user.id, id);
    if (!access) return jsonError(NOT_FOUND, 404);
    if (!access.canEdit) return jsonError("You can't edit items in this list", 403);

    const body = await readJson(request);
    if (body === undefined) return jsonError("Invalid JSON body", 400);
    const result = validateUpdateItem(body);
    if (!result.ok) return jsonError(result.error, 400);

    if (!mongoose.isValidObjectId(itemId)) return jsonError(NOT_FOUND, 404);
    const fields = withPriceUnitRule(result.value);
    const { name } = fields;
    if (name !== undefined && (await itemNameTaken(access.folder._id, name, itemId))) {
      return jsonError(itemExistsMessage(name), 409);
    }
    if (fields.group) fields.group = await existingGroupName(access.folder._id, fields.group, { exceptItemId: itemId });
    // Filtering by folder too means an item from another folder is simply "not found".
    let item = await Item.findOneAndUpdate({ _id: itemId, folder: access.folder._id }, toItemUpdate(fields), {
      returnDocument: "after",
      runValidators: true,
    })
      .populate(DONE_BY_NAME)
      .lean<ItemDoc>();
    if (!item) return jsonError(NOT_FOUND, 404);
    // Only a unit was sent, but the item has no price: drop the stray unit.
    if (item.priceUnit && item.price == null) {
      item = await Item.findOneAndUpdate(
        { _id: item._id },
        { $unset: { priceUnit: "" } },
        { returnDocument: "after" }
      )
        .populate(DONE_BY_NAME)
        .lean<ItemDoc>();
      if (!item) return jsonError(NOT_FOUND, 404);
    }
    const dto = serializeItem(item);
    await publishFolderEvent(id, EVENTS.itemUpdated, { item: dto }, getSocketId(request));
    // Progress counts checklist items only, so turning it on or off changes the counts.
    if (fields.checklist !== undefined) {
      // Off: this item leaves the count, so the ones left may now all be done.
      if (fields.checklist === false) {
        const completed = await completeFolderIfAllDone(access.folder._id);
        if (completed) await publishFolderEvent(id, EVENTS.folderUpdated, { folder: serializeFolder(completed) });
      }
      await publishFolderProgress(access.folder._id);
    }
    return Response.json(dto);
  } catch (err) {
    return serverError(err);
  }
}

// DELETE /api/folders/:id/items/:itemId
export async function DELETE(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const user = await requireUser(request);
    if (user instanceof Response) return user;

    const { id, itemId } = await ctx.params;
    const access = await getFolderAccess(user.id, id);
    if (!access) return jsonError(NOT_FOUND, 404);
    if (!access.canEdit) return jsonError("You can't delete items in this list", 403);

    if (!mongoose.isValidObjectId(itemId)) return jsonError(NOT_FOUND, 404);
    const { deletedCount } = await Item.deleteOne({ _id: itemId, folder: access.folder._id });
    if (deletedCount === 0) return jsonError(NOT_FOUND, 404);
    await publishFolderEvent(id, EVENTS.itemDeleted, { itemId }, getSocketId(request));
    // Everything done → the list moves to "completed" (sent to everyone, me included).
    const completed = await completeFolderIfAllDone(access.folder._id);
    if (completed) await publishFolderEvent(id, EVENTS.folderUpdated, { folder: serializeFolder(completed) });
    await publishFolderProgress(access.folder._id);
    return new Response(null, { status: 204 });
  } catch (err) {
    return serverError(err);
  }
}
