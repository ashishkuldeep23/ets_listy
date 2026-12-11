import { describe, it, expect } from "vitest";
import { MemoryStorage } from "@/test/memoryStorage";
import { MAX_LISTS, clearGroupState, isGroupClosed, renameGroupState, setGroupClosed } from "@/lib/groupState";

describe("groupState", () => {
  it("remembers closed groups per list, and opening forgets them", () => {
    const s = new MemoryStorage();
    expect(isGroupClosed("/folders/a", "Veg", s)).toBe(false);
    setGroupClosed("/folders/a", "Veg", true, s);
    setGroupClosed("/folders/a", "", true, s); // "Ungrouped"
    expect(isGroupClosed("/folders/a", "Veg", s)).toBe(true);
    expect(isGroupClosed("/folders/a", "", s)).toBe(true);
    // Another list is separate.
    expect(isGroupClosed("/folders/b", "Veg", s)).toBe(false);

    setGroupClosed("/folders/a", "Veg", false, s);
    expect(isGroupClosed("/folders/a", "Veg", s)).toBe(false);
    // Closing twice keeps one entry.
    setGroupClosed("/folders/a", "", true, s);
    expect(JSON.parse(s.getItem("listy:closed-groups") ?? "{}")).toEqual({ "/folders/a": [""] });
  });

  it("a renamed group keeps its state", () => {
    const s = new MemoryStorage();
    setGroupClosed("/folders/a", "Veg", true, s);
    renameGroupState("/folders/a", "Veg", "Vegetables", s);
    expect(isGroupClosed("/folders/a", "Veg", s)).toBe(false);
    expect(isGroupClosed("/folders/a", "Vegetables", s)).toBe(true);
    // An open group stays open.
    renameGroupState("/folders/a", "Fruit", "Fruits", s);
    expect(isGroupClosed("/folders/a", "Fruits", s)).toBe(false);
  });

  it("forgets the lists touched longest ago past the cap", () => {
    const s = new MemoryStorage();
    for (let i = 0; i <= MAX_LISTS; i++) setGroupClosed(`/folders/${i}`, "G", true, s);
    expect(isGroupClosed("/folders/0", "G", s)).toBe(false);
    expect(isGroupClosed("/folders/1", "G", s)).toBe(true);
    expect(isGroupClosed(`/folders/${MAX_LISTS}`, "G", s)).toBe(true);
  });

  it("ignores bad stored data and works with no storage", () => {
    const s = new MemoryStorage();
    s.setItem("listy:closed-groups", "not json");
    expect(isGroupClosed("/folders/a", "Veg", s)).toBe(false);
    s.setItem("listy:closed-groups", JSON.stringify({ "/folders/a": [1, "Veg"], "/folders/b": "x" }));
    expect(isGroupClosed("/folders/a", "Veg", s)).toBe(true);
    expect(isGroupClosed("/folders/b", "x", s)).toBe(false);
    expect(isGroupClosed("/folders/a", "Veg", null)).toBe(false);
    expect(() => setGroupClosed("/folders/a", "Veg", true, null)).not.toThrow();
  });

  it("clearGroupState forgets everything", () => {
    const s = new MemoryStorage();
    setGroupClosed("/folders/a", "Veg", true, s);
    clearGroupState(s);
    expect(isGroupClosed("/folders/a", "Veg", s)).toBe(false);
  });
});
