import { connectDB } from "@/lib/db";
import { LIMITS } from "@/lib/limits";
import { User } from "@/models/User";

// "Try the demo": one shared account anyone can enter with a single click,
// for people who want to look around before signing up. Turned on by setting
// DEMO_LOGIN_EMAIL. The server logs the visitor straight in, so no id or
// password ever goes to the browser (there is no password: the account can't
// be entered any other way). Server only.

const DEFAULT_NAME = "Demo User";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface DemoAccount {
  email: string;
  name: string;
}

/** The demo account's settings, or null when demo login is off (or the email isn't one). Read per request. */
export function getDemoAccount(): DemoAccount | null {
  const email = process.env.DEMO_LOGIN_EMAIL?.trim().toLowerCase();
  if (!email || email.length > LIMITS.EMAIL_MAX || !EMAIL_RE.test(email)) return null;
  const name = process.env.DEMO_LOGIN_NAME?.trim().slice(0, LIMITS.USER_NAME_MAX) || DEFAULT_NAME;
  return { email, name };
}

export const isDemoLoginEnabled = (): boolean => getDemoAccount() !== null;

/** True for the shared demo account: everyone uses it, so its name and password stay as they are. */
export function isDemoEmail(email: string): boolean {
  return getDemoAccount()?.email === email.trim().toLowerCase();
}

/**
 * The demo account's user id, made the first time. Null when demo login is
 * off, or when the email already belongs to a real account: that one must
 * never become enterable with one click.
 */
export async function findOrCreateDemoUser(): Promise<string | null> {
  const demo = getDemoAccount();
  if (!demo) return null;
  await connectDB();
  const existing = await User.findOne({ email: demo.email }).select("demo").lean();
  if (existing) {
    if (existing.demo === true) return String(existing._id);
    console.error("DEMO_LOGIN_EMAIL belongs to a real account; demo login refused");
    return null;
  }
  try {
    const user = await User.create({ name: demo.name, email: demo.email, demo: true });
    return String(user._id);
  } catch (err) {
    // Two first clicks at once: the unique email index stops the second; use the winner.
    if (typeof err === "object" && err !== null && "code" in err && err.code === 11000) {
      const winner = await User.findOne({ email: demo.email, demo: true }).select("_id").lean();
      if (winner) return String(winner._id);
    }
    throw err;
  }
}
