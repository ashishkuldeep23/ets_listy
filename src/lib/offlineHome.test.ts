import { beforeEach, describe, expect, it } from "vitest";
import {
  getCachedFolder,
  getCachedFolders,
  getCachedHomeFolders,
  getCachedSavedItems,
  mergeHomeFolders,
  saveCachedFolders,
  saveCachedSavedItems,
} from "@/lib/offlineHome";
import { clearOfflineLists } from "@/lib/offlineLists";
import { MemoryStorage } from "@/test/memoryStorage";
import type { FolderSummaryDTO } from "@/types";

const folder = (id: string): FolderSummaryDTO => ({
  id,
  name: `List ${id}`,
  status: "active",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  role: "owner",
  canCheck: true,
  canEdit: true,
  canManage: true,
  sharedBy: null,
  itemCount: 3,
  doneCount: 1,
});

const NOW = new Date("2026-10-11T10:00:00.000Z");
let storage: MemoryStorage;

beforeEach(() => {
  storage = new MemoryStorage();
});

const at = (id: string, updatedAt: string): FolderSummaryDTO => ({ ...folder(id), updatedAt });

describe("mergeHomeFolders", () => {
  it("puts my lists and shared lists together, newest first", () => {
    const mine = [at("a", "2026-03-01T00:00:00.000Z"), at("c", "2026-01-01T00:00:00.000Z")];
    const shared = [at("b", "2026-02-01T00:00:00.000Z")];
    expect(mergeHomeFolders(mine, shared).map((f) => f.id)).toEqual(["a", "b", "c"]);
  });

  it("shows a folder in both only once, and handles empty input", () => {
    expect(mergeHomeFolders([folder("a")], [folder("a")]).map((f) => f.id)).toEqual(["a"]);
    expect(mergeHomeFolders([], [])).toEqual([]);
  });
});

describe("getCachedHomeFolders", () => {
  it("merges both cached tabs and keeps the older savedAt", () => {
    saveCachedFolders("mine", [at("a", "2026-01-01T00:00:00.000Z")], new Date("2026-10-11T10:00:00.000Z"), storage);
    saveCachedFolders("shared", [at("b", "2026-02-01T00:00:00.000Z")], new Date("2026-10-10T10:00:00.000Z"), storage);
    const home = getCachedHomeFolders(storage);
    expect(home?.folders.map((f) => f.id)).toEqual(["b", "a"]);
    expect(home?.savedAt).toBe("2026-10-10T10:00:00.000Z");
  });

  it("works with only one tab cached, and is null with none", () => {
    expect(getCachedHomeFolders(storage)).toBeNull();
    expect(getCachedHomeFolders(null)).toBeNull();
    saveCachedFolders("shared", [folder("b")], NOW, storage);
    expect(getCachedHomeFolders(storage)).toEqual({ folders: [folder("b")], savedAt: NOW.toISOString() });
  });
});

describe("saveCachedFolders / getCachedFolders", () => {
  it("keeps each tab separately", () => {
    saveCachedFolders("mine", [folder("a")], NOW, storage);
    saveCachedFolders("shared", [folder("b")], NOW, storage);
    expect(getCachedFolders("mine", storage)).toEqual({ folders: [folder("a")], savedAt: NOW.toISOString() });
    expect(getCachedFolders("shared", storage)?.folders.map((f) => f.id)).toEqual(["b"]);
  });

  it("returns null when nothing was saved, or without storage", () => {
    expect(getCachedFolders("mine", storage)).toBeNull();
    expect(getCachedFolders("mine", null)).toBeNull();
    expect(() => saveCachedFolders("mine", [], NOW, null)).not.toThrow();
  });

  it.each([
    ["bad JSON", "{"],
    ["no folders", JSON.stringify({ savedAt: "x" })],
    ["a folder without counts", JSON.stringify({ savedAt: "x", folders: [{ ...folder("a"), itemCount: "3" }] })],
    ["an unknown status", JSON.stringify({ savedAt: "x", folders: [{ ...folder("a"), status: "lost" }] })],
  ])("treats %s as nothing saved", (_label, raw) => {
    storage.setItem("listy:offline:#home-mine", raw);
    expect(getCachedFolders("mine", storage)).toBeNull();
  });

  it("is cleared on logout with the offline lists", () => {
    saveCachedFolders("mine", [folder("a")], NOW, storage);
    clearOfflineLists(storage);
    expect(getCachedFolders("mine", storage)).toBeNull();
  });
});

describe("getCachedFolder", () => {
  it("finds a list's card in either tab", () => {
    saveCachedFolders("mine", [folder("a")], NOW, storage);
    saveCachedFolders("shared", [folder("b")], NOW, storage);
    expect(getCachedFolder("a", storage)?.id).toBe("a");
    expect(getCachedFolder("b", storage)?.id).toBe("b");
  });

  it("returns null for an unknown list, or without storage", () => {
    saveCachedFolders("mine", [folder("a")], NOW, storage);
    expect(getCachedFolder("z", storage)).toBeNull();
    expect(getCachedFolder("a", null)).toBeNull();
  });
});

describe("saveCachedSavedItems / getCachedSavedItems", () => {
  const saved = (id: string, name: string) => ({
    id,
    name,
    category: null,
    price: null,
    priceUnit: null,
    quantity: null,
    description: null,
    url: null,
    checklist: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  });

  it("searches names like the server does (contains, any case)", () => {
    saveCachedSavedItems([saved("1", "Milk"), saved("2", "Oat milk"), saved("3", "Bread")], storage);
    expect(getCachedSavedItems(" MILK ", storage)?.map((s) => s.id)).toEqual(["1", "2"]);
    expect(getCachedSavedItems("", storage)).toHaveLength(3);
  });

  it("returns null when never loaded or malformed, and skips bad entries", () => {
    expect(getCachedSavedItems("", storage)).toBeNull();
    storage.setItem("listy:offline:#saved-items", "{");
    expect(getCachedSavedItems("", storage)).toBeNull();
    storage.setItem("listy:offline:#saved-items", JSON.stringify([{ id: 1 }, saved("1", "Milk")]));
    expect(getCachedSavedItems("", storage)?.map((s) => s.name)).toEqual(["Milk"]);
  });
});
