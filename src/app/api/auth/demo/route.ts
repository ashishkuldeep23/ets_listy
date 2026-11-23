import { NextResponse } from "next/server";
import { setSessionCookie } from "@/lib/auth";
import { findOrCreateDemoUser } from "@/lib/demo";
import { jsonError, serverError, tooManyRequests } from "@/lib/http";
import { getClientIp, rateLimit } from "@/lib/rateLimit";
import { User } from "@/models/User";
import type { SessionUser } from "@/types";

// POST /api/auth/demo (no body) → logs into the shared demo account and sets
// the session cookie. 404 when demo login is off. The server picks the account,
// so nothing secret is sent or needed by the browser.
export async function POST(request: Request): Promise<Response> {
  // Roomy: a whole college or mobile network can share one IP.
  const limit = rateLimit(`demo:${getClientIp(request)}`, { limit: 30 });
  if (!limit.ok) return tooManyRequests(limit.retryAfter);

  try {
    const userId = await findOrCreateDemoUser();
    if (!userId) return jsonError("Demo login isn't available", 404);
    const user = await User.findById(userId).lean();
    if (!user) return jsonError("Demo login isn't available", 404);
    const body: SessionUser = { id: userId, name: user.name, email: user.email };
    return await setSessionCookie(NextResponse.json(body), userId);
  } catch (err) {
    return serverError(err);
  }
}
