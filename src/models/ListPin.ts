import mongoose, { type Model, type Types } from "mongoose";

// An item or group I pinned inside a list. Pins are mine only: other members
// of the list don't see them. `key` is the item id or the group name.

export type ListPinKind = "item" | "group";

export interface IListPin {
  user: Types.ObjectId;
  folder: Types.ObjectId;
  kind: ListPinKind;
  key: string;
  createdAt: Date;
  updatedAt: Date;
}

const listPinSchema = new mongoose.Schema<IListPin>(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    folder: { type: mongoose.Schema.Types.ObjectId, ref: "Folder", required: true },
    kind: { type: String, enum: ["item", "group"], required: true },
    key: { type: String, required: true },
  },
  { timestamps: true }
);

// One pin per thing; also the "my pins in this list" query.
listPinSchema.index({ user: 1, folder: 1, kind: 1, key: 1 }, { unique: true });
// Group renames and deletes touch everyone's pins of one list.
listPinSchema.index({ folder: 1, kind: 1, key: 1 });

export const ListPin: Model<IListPin> =
  (mongoose.models.ListPin as Model<IListPin> | undefined) ?? mongoose.model<IListPin>("ListPin", listPinSchema);
