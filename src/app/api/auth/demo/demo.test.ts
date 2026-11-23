import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUserAndCookie, json, makeRequest, sessionCookieFrom, setupTestDb } from "@/test/setup";
import { POST as demoLogin } from "@/app/api/auth/demo/route";
import { GET as me, PATCH as patchMe } from "@/app/api/auth/me/route";
import { GET as passwordStatus, POST as setPassword } from "@/app/api/auth/password/route";
import { findOrCreateGoogleUser } from "@/lib/auth";
import { resetRateLimits } from "@/lib/rateLimit";
import { User } from "@/models/User";
import type { PasswordStatus, SessionUser } from "@/types";

setupTestDb();

const DEMO = "demo@listy.local";
const login = () => demoLogin(makeRequest("/api/auth/demo", { method: "POST" }));

beforeEach(() => {
  resetRateLimits();
  vi.stubEnv("DEMO_LOGIN_EMAIL", DEMO);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/auth/demo", () => {
  it("logs into the demo account, making it once, with no password", async () => {
    const res = await login();
    expect(res.status).toBe(200);
    const body = await json<SessionUser>(res);
    expect(body).toMatchObject({ name: "Demo User", email: DEMO });

    const cookie = sessionCookieFrom(res);
    expect(cookie).toBeTruthy();
    expect(await json<SessionUser>(await me(makeRequest("/api/auth/me", { cookie })))).toMatchObject({ id: body.id });

    // A second visitor gets the same account.
    expect((await json<SessionUser>(await login())).id).toBe(body.id);
    expect(await User.countDocuments({ email: DEMO })).toBe(1);
    expect((await User.findOne({ email: DEMO }).select("+passwordHash").lean())?.passwordHash).toBeUndefined();
  });

  it("uses DEMO_LOGIN_NAME when set", async () => {
    vi.stubEnv("DEMO_LOGIN_NAME", "Guest Tour");
    expect(await json<SessionUser>(await login())).toMatchObject({ name: "Guest Tour" });
  });

  it("is off (404, no cookie) when DEMO_LOGIN_EMAIL is empty or not an email", async () => {
    for (const value of ["", "not-an-email"]) {
      vi.stubEnv("DEMO_LOGIN_EMAIL", value);
      const res = await login();
      expect(res.status).toBe(404);
      expect(sessionCookieFrom(res)).toBeNull();
    }
    expect(await User.countDocuments()).toBe(0);
  });

  it("never logs into a real account that has the demo email", async () => {
    await createUserAndCookie({ email: DEMO });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await login();
    expect(res.status).toBe(404);
    expect(sessionCookieFrom(res)).toBeNull();
  });

  it("the demo account's name and password can't be changed", async () => {
    const cookie = sessionCookieFrom(await login());
    expect((await patchMe(makeRequest("/api/auth/me", { method: "PATCH", cookie, body: { name: "Rude" } }))).status).toBe(403);
    expect((await User.findOne({ email: DEMO }).lean())?.name).toBe("Demo User");

    expect(await json<PasswordStatus>(await passwordStatus(makeRequest("/api/auth/password", { cookie })))).toMatchObject({ allowed: false });
    const res = await setPassword(makeRequest("/api/auth/password", { method: "POST", cookie, body: { newPassword: "takeover123" } }));
    expect(res.status).toBe(403);
  });

  it("a Google account with the same email can't take the demo account over", async () => {
    await login();
    expect(await findOrCreateGoogleUser({ sub: "g-1", email: DEMO, name: "Someone" })).toBeNull();
  });

  it("is rate-limited per IP", async () => {
    for (let i = 0; i < 30; i++) await login();
    expect((await login()).status).toBe(429);
  });
});
