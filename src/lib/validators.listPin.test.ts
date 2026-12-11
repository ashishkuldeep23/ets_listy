import { describe, it, expect } from "vitest";
import { validateListPin } from "@/lib/validators";
import { LIMITS } from "@/lib/limits";

const ID = "652f1c2b9d3e4a0012345678";

describe("validateListPin", () => {
  it("accepts an item or a group", () => {
    expect(validateListPin({ item: ID, pinned: true })).toEqual({
      ok: true,
      value: { kind: "item", key: ID, pinned: true },
    });
    expect(validateListPin({ item: ID.toUpperCase(), pinned: false })).toEqual({
      ok: true,
      value: { kind: "item", key: ID, pinned: false },
    });
    expect(validateListPin({ group: "  Veg ", pinned: true })).toEqual({
      ok: true,
      value: { kind: "group", key: "Veg", pinned: true },
    });
  });

  it("rejects missing, both, or empty targets", () => {
    expect(validateListPin({ pinned: true }).ok).toBe(false);
    expect(validateListPin({ item: ID, group: "Veg", pinned: true }).ok).toBe(false);
    expect(validateListPin({ group: "   ", pinned: true }).ok).toBe(false);
    expect(validateListPin({ group: "x".repeat(LIMITS.ITEM_GROUP_MAX + 1), pinned: true }).ok).toBe(false);
    expect(validateListPin({ item: "not-an-id", pinned: true }).ok).toBe(false);
  });

  it("rejects bad types (including operator objects)", () => {
    expect(validateListPin(null).ok).toBe(false);
    expect(validateListPin([]).ok).toBe(false);
    expect(validateListPin("x").ok).toBe(false);
    expect(validateListPin({ item: ID, pinned: "yes" }).ok).toBe(false);
    expect(validateListPin({ item: ID }).ok).toBe(false);
    expect(validateListPin({ item: { $gt: "" }, pinned: true }).ok).toBe(false);
    expect(validateListPin({ group: { $ne: null }, pinned: true }).ok).toBe(false);
    expect(validateListPin({ group: 5, pinned: true }).ok).toBe(false);
  });
});
