import { describe, it, expect } from "vitest";
import {
  isValidStatus,
  validateCreateFolder,
  validateCreateItem,
  validateLogin,
  validateRenameGroup,
  validateSignup,
  validateToggle,
  validateUpdateFolder,
  validateUpdateItem,
  validateCreateSavedItem,
  validateUpdateSavedItem,
  cleanSearchQuery,
  cleanItemUrl,
} from "@/lib/validators";
import { LIMITS } from "@/lib/limits";
import { STATUS_VALUES } from "@/lib/constants";

const good = { name: "Asha", email: "Asha@Example.com", password: "password123", confirmPassword: "password123" };
const withPassword = (password: unknown) => ({ ...good, password, confirmPassword: password });

describe("validateSignup", () => {
  it("accepts good input, trims name and lowercases email", () => {
    const r = validateSignup({ ...good, name: "  Asha  " });
    expect(r).toEqual({ ok: true, value: { name: "Asha", email: "asha@example.com", password: "password123", next: "/" } });
  });

  it("keeps only allowed fields", () => {
    const r = validateSignup({ ...good, _id: "x", passwordHash: "y", isAdmin: true });
    expect(r.ok && Object.keys(r.value).sort()).toEqual(["email", "name", "next", "password"]);
  });

  it("needs the confirmation to match exactly", () => {
    expect(validateSignup({ ...good, confirmPassword: "password124" }).ok).toBe(false);
    expect(validateSignup({ ...good, confirmPassword: "password123 " }).ok).toBe(false);
    expect(validateSignup({ ...good, confirmPassword: undefined }).ok).toBe(false);
    expect(validateSignup({ ...good, confirmPassword: { $ne: null } }).ok).toBe(false);
  });

  it("keeps a safe next path and drops an unsafe one", () => {
    const next = (value: unknown) => {
      const r = validateSignup({ ...good, next: value });
      return r.ok ? r.value.next : null;
    };
    expect(next("/share/abc")).toBe("/share/abc");
    expect(next("https://evil.example")).toBe("/");
    expect(next("//evil.example")).toBe("/");
    expect(next({ $gt: "" })).toBe("/");
  });

  it("rejects missing or blank fields", () => {
    expect(validateSignup({ ...good, name: "  " }).ok).toBe(false);
    expect(validateSignup({ ...good, email: undefined }).ok).toBe(false);
    expect(validateSignup({ ...good, password: undefined }).ok).toBe(false);
  });

  it("rejects bad emails", () => {
    for (const email of ["nope", "a@b", "a b@c.com", `${"x".repeat(250)}@a.com`]) {
      expect(validateSignup({ ...good, email }).ok).toBe(false);
    }
  });

  it("enforces password length (8 chars to 72 bytes)", () => {
    expect(validateSignup(withPassword("short")).ok).toBe(false);
    expect(validateSignup(withPassword("x".repeat(73))).ok).toBe(false);
    // 25 three-byte characters = 75 bytes, over the bcrypt limit even though only 25 chars.
    expect(validateSignup(withPassword("₹".repeat(25))).ok).toBe(false);
    expect(validateSignup(withPassword("x".repeat(72))).ok).toBe(true);
  });

  it("rejects name over 60 characters", () => {
    expect(validateSignup({ ...good, name: "x".repeat(61) }).ok).toBe(false);
  });

  it("rejects non-object bodies and operator objects", () => {
    expect(validateSignup(null).ok).toBe(false);
    expect(validateSignup([]).ok).toBe(false);
    expect(validateSignup({ ...good, email: { $gt: "" } }).ok).toBe(false);
    expect(validateSignup({ ...good, password: { $ne: null } }).ok).toBe(false);
  });
});

describe("validateLogin", () => {
  it("accepts and lowercases email", () => {
    expect(validateLogin({ email: " A@B.com ", password: "x" })).toEqual({
      ok: true,
      value: { email: "a@b.com", password: "x" },
    });
  });

  it("rejects missing fields and operator objects", () => {
    expect(validateLogin({ password: "x" }).ok).toBe(false);
    expect(validateLogin({ email: "a@b.com" }).ok).toBe(false);
    expect(validateLogin({ email: { $gt: "" }, password: "x" }).ok).toBe(false);
    expect(validateLogin({ email: "a@b.com", password: { $ne: null } }).ok).toBe(false);
    expect(validateLogin("x").ok).toBe(false);
  });
});

describe("folder validators", () => {
  it("accepts and trims a name, dropping other fields", () => {
    expect(validateCreateFolder({ name: " Market ", owner: "x", _id: "y" })).toEqual({ ok: true, value: { name: "Market" } });
  });

  it("rejects bad names", () => {
    for (const name of [undefined, "", "   ", 5, "x".repeat(61), { $gt: "" }, ["a"]]) {
      expect(validateCreateFolder({ name }).ok).toBe(false);
    }
    expect(validateUpdateFolder({}).ok).toBe(false);
    expect(validateUpdateFolder({ name: "" }).ok).toBe(false);
    expect(validateUpdateFolder(null).ok).toBe(false);
  });
});

describe("folder status validation", () => {
  it("accepts every configured status on create and update", () => {
    for (const status of STATUS_VALUES) {
      expect(validateCreateFolder({ name: "F", status })).toEqual({ ok: true, value: { name: "F", status } });
      expect(validateUpdateFolder({ status })).toEqual({ ok: true, value: { status } });
    }
  });

  it("leaves status out when not given (schema default applies)", () => {
    expect(validateCreateFolder({ name: "F" })).toEqual({ ok: true, value: { name: "F" } });
  });

  it("rejects unknown statuses and operator objects", () => {
    for (const status of ["done", "", "ACTIVE", null, 1, { $ne: null }, ["active"]]) {
      expect(validateCreateFolder({ name: "F", status }).ok).toBe(false);
      expect(validateUpdateFolder({ status }).ok).toBe(false);
    }
  });

  it("isValidStatus guards the ?status= query param", () => {
    expect(isValidStatus("pending")).toBe(true);
    expect(isValidStatus("toString")).toBe(false);
    expect(isValidStatus(undefined)).toBe(false);
  });
});

describe("item validators", () => {
  it("accepts a name with optional fields and trims text", () => {
    expect(validateCreateItem({ name: " Milk ", category: " Dairy ", price: 60.5, description: " 1L " })).toEqual({
      ok: true,
      value: { fields: { name: "Milk", category: "Dairy", price: 60.5, description: "1L" }, saveToProfile: false },
    });
  });

  it("treats empty optional text as null and drops unknown fields", () => {
    expect(validateCreateItem({ name: "Milk", category: "  ", done: true, folder: "x" })).toEqual({
      ok: true,
      value: { fields: { name: "Milk", category: null }, saveToProfile: false },
    });
  });

  it("rounds price to paise", () => {
    const r = validateCreateItem({ name: "A", price: 0.1 + 0.2 });
    expect(r.ok && r.value.fields.price).toBe(0.3);
  });

  it("rejects bad prices", () => {
    for (const price of ["12", -1, NaN, Infinity, LIMITS.ITEM_PRICE_MAX + 1, { $gt: 0 }, true]) {
      expect(validateCreateItem({ name: "A", price }).ok).toBe(false);
    }
  });

  it("rejects bad names and over-long text", () => {
    for (const name of [undefined, "", "  ", 1, { $ne: null }, "x".repeat(LIMITS.ITEM_NAME_MAX + 1)]) {
      expect(validateCreateItem({ name }).ok).toBe(false);
    }
    expect(validateCreateItem({ name: "A", category: "x".repeat(LIMITS.ITEM_CATEGORY_MAX + 1) }).ok).toBe(false);
    expect(validateCreateItem({ name: "A", description: "x".repeat(LIMITS.ITEM_DESCRIPTION_MAX + 1) }).ok).toBe(false);
  });

  it("update allows null to clear, needs at least one field", () => {
    expect(validateUpdateItem({ price: null, category: null })).toEqual({ ok: true, value: { price: null, category: null } });
    expect(validateUpdateItem({}).ok).toBe(false);
    expect(validateUpdateItem({ name: null }).ok).toBe(false);
  });

  it("toggle needs a real boolean", () => {
    expect(validateToggle({ done: true })).toEqual({ ok: true, value: { done: true, notFound: false } });
    for (const done of ["true", 1, null, undefined]) expect(validateToggle({ done }).ok).toBe(false);
  });

  it("toggle accepts notFound only as a boolean, and only with done: true", () => {
    expect(validateToggle({ done: true, notFound: true })).toEqual({ ok: true, value: { done: true, notFound: true } });
    expect(validateToggle({ done: false, notFound: false })).toEqual({ ok: true, value: { done: false, notFound: false } });
    expect(validateToggle({ done: false, notFound: true }).ok).toBe(false);
    for (const notFound of ["true", 1, null, { $ne: false }]) expect(validateToggle({ done: true, notFound }).ok).toBe(false);
  });
});

describe("group validation", () => {
  it("accepts, trims and clears groups on items", () => {
    expect(validateCreateItem({ name: "A", group: " Veg " })).toEqual({
      ok: true,
      value: { fields: { name: "A", group: "Veg" }, saveToProfile: false },
    });
    expect(validateUpdateItem({ group: null })).toEqual({ ok: true, value: { group: null } });
    expect(validateCreateItem({ name: "A", group: { $ne: null } }).ok).toBe(false);
    expect(validateCreateItem({ name: "A", group: "x".repeat(LIMITS.ITEM_GROUP_MAX + 1) }).ok).toBe(false);
  });

  it("rename needs a from; to may be empty (ungroup)", () => {
    expect(validateRenameGroup({ from: " Veg ", to: " Veggies " })).toEqual({ ok: true, value: { from: "Veg", to: "Veggies" } });
    expect(validateRenameGroup({ from: "Veg", to: "" })).toEqual({ ok: true, value: { from: "Veg", to: null } });
    expect(validateRenameGroup({ from: "Veg" })).toEqual({ ok: true, value: { from: "Veg", to: null } });
    expect(validateRenameGroup({ to: "X" }).ok).toBe(false);
  });

  it("from: null names the ungrouped items, and then needs a to", () => {
    expect(validateRenameGroup({ from: null, to: " Veg " })).toEqual({ ok: true, value: { from: null, to: "Veg" } });
    expect(validateRenameGroup({ from: null, to: "" }).ok).toBe(false);
    expect(validateRenameGroup({ from: null, to: "   " }).ok).toBe(false);
    expect(validateRenameGroup({ from: null, to: null }).ok).toBe(false);
    expect(validateRenameGroup({ from: null }).ok).toBe(false);
    expect(validateRenameGroup({ from: "", to: "X" }).ok).toBe(false);
    expect(validateRenameGroup({ from: null, to: { $ne: null } }).ok).toBe(false);
    expect(validateRenameGroup({ from: null, to: "x".repeat(LIMITS.ITEM_GROUP_MAX + 1) }).ok).toBe(false);
  });
});

describe("saveToProfile and saved-item validation", () => {
  it("reads saveToProfile as a separate flag", () => {
    const r = validateCreateItem({ name: "A", saveToProfile: true });
    expect(r).toEqual({ ok: true, value: { fields: { name: "A" }, saveToProfile: true } });
    expect(validateCreateItem({ name: "A", saveToProfile: "yes" }).ok).toBe(false);
  });

  it("saved items drop `group`", () => {
    expect(validateCreateSavedItem({ name: "Milk", group: "Dairy", price: 60 })).toEqual({
      ok: true,
      value: { name: "Milk", price: 60 },
    });
    expect(validateUpdateSavedItem({ group: "X" }).ok).toBe(false); // nothing left to update
    expect(validateUpdateSavedItem({ price: null })).toEqual({ ok: true, value: { price: null } });
  });

  it("cleans the search query", () => {
    expect(cleanSearchQuery("  milk ")).toBe("milk");
    expect(cleanSearchQuery("   ")).toBeNull();
    expect(cleanSearchQuery(null)).toBeNull();
    expect(cleanSearchQuery("x".repeat(500))?.length).toBe(LIMITS.SEARCH_QUERY_MAX);
  });
});

describe("cleanItemUrl", () => {
  it("keeps http(s) links and adds https:// to bare addresses", () => {
    expect(cleanItemUrl("https://example.com/work")).toEqual({ value: "https://example.com/work" });
    expect(cleanItemUrl("  example.com/a?b=1 ")).toEqual({ value: "https://example.com/a?b=1" });
    expect(cleanItemUrl("http://my.site")).toEqual({ value: "http://my.site/" });
  });

  it("treats empty as clear and missing as not sent", () => {
    expect(cleanItemUrl("")).toEqual({ value: null });
    expect(cleanItemUrl(null)).toEqual({ value: null });
    expect(cleanItemUrl(undefined)).toEqual({ value: undefined });
  });

  it("rejects links that could run code or aren't web addresses", () => {
    for (const bad of ["javascript:alert(1)", "data:text/html,hi", "ftp://x.com", "mailto:a@b.co", "work", "https://"]) {
      expect(cleanItemUrl(bad).error, bad).toBeDefined();
    }
  });

  it("rejects bad types and over-long links", () => {
    expect(cleanItemUrl(42).error).toBeDefined();
    expect(cleanItemUrl({ $gt: "" }).error).toBeDefined();
    expect(cleanItemUrl(`https://a.com/${"x".repeat(LIMITS.ITEM_URL_MAX)}`).error).toBeDefined();
  });

  it("flows through the item validators", () => {
    const r = validateCreateItem({ name: "Portfolio", url: "dribbble.com/me" });
    expect(r.ok && r.value.fields.url).toBe("https://dribbble.com/me");
    expect(validateUpdateItem({ url: "javascript:void(0)" }).ok).toBe(false);
  });
});

describe("checklist (tick box on / off)", () => {
  it("is left out unless sent, and kept as true / false", () => {
    expect(validateCreateItem({ name: "A" })).toEqual({ ok: true, value: { fields: { name: "A" }, saveToProfile: false } });
    expect(validateCreateItem({ name: "A", checklist: false })).toEqual({
      ok: true,
      value: { fields: { name: "A", checklist: false }, saveToProfile: false },
    });
    expect(validateUpdateItem({ checklist: true })).toEqual({ ok: true, value: { checklist: true } });
  });

  it("rejects anything but a boolean", () => {
    for (const checklist of ["false", 0, 1, null, {}, []]) {
      expect(validateCreateItem({ name: "A", checklist }).ok).toBe(false);
      expect(validateUpdateItem({ checklist }).ok).toBe(false);
    }
  });

  it("is a saved-item field too", () => {
    expect(validateCreateSavedItem({ name: "A", checklist: false })).toEqual({ ok: true, value: { name: "A", checklist: false } });
    expect(validateUpdateSavedItem({ checklist: false })).toEqual({ ok: true, value: { checklist: false } });
    expect(validateUpdateSavedItem({ checklist: "no" }).ok).toBe(false);
  });
});
