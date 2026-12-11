// The "Buy me a coffee" link in the footer. Set BUY_ME_A_COFFEE_URL to your page
// (e.g. https://buymeacoffee.com/yourname); unset or invalid hides the link.

/** The link to show, or null. Only https URLs, so a typo can't become a javascript: link. */
export function buyMeACoffeeUrl(value: string | undefined = process.env.BUY_ME_A_COFFEE_URL): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}
