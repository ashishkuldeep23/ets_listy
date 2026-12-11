import { describe, expect, it } from "vitest";
import { buyMeACoffeeUrl } from "@/lib/support";

describe("buyMeACoffeeUrl", () => {
  it("returns a trimmed https URL", () => {
    expect(buyMeACoffeeUrl("  https://buymeacoffee.com/asha ")).toBe("https://buymeacoffee.com/asha");
  });
  it.each([
    ["unset", undefined],
    ["empty", "   "],
    ["not a URL", "buymeacoffee.com/asha"],
    ["http", "http://buymeacoffee.com/asha"],
    ["javascript", "javascript:alert(1)"],
  ])("hides the link when %s", (_label, value) => {
    expect(buyMeACoffeeUrl(value)).toBeNull();
  });
});
