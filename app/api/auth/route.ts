import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { cookieName, cookieToken, googleIdentity, userId } from "../../../lib/auth";
import { limit } from "../../../lib/rate-limit";
import { redis } from "../../../lib/redis";

const nonceSeconds = 10 * 60;
const sessionSeconds = 30 * 24 * 60 * 60;
const readProfile = `
local fields = redis.call('HMGET', KEYS[1], 'name', 'points', 'words', 'rounds', 'wins')
if not fields[1] then return nil end
return cjson.encode({
  name = fields[1], points = tonumber(fields[2]), words = tonumber(fields[3]),
  rounds = tonumber(fields[4] or 0), wins = tonumber(fields[5] or 0)
})
`;
const signIn = `
if redis.call('DEL', KEYS[2]) == 0 then return nil end
redis.call('HSET', KEYS[1], 'name', ARGV[1])
redis.call('HSETNX', KEYS[1], 'points', 0)
redis.call('HSETNX', KEYS[1], 'words', 0)
redis.call('SET', KEYS[3], cjson.encode({sub = ARGV[2]}), 'EX', ARGV[3])
${readProfile}`;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function setCookie(response: NextResponse, request: NextRequest, kind: "nonce" | "session", token: string, maxAge: number) {
  const secure = request.nextUrl.protocol === "https:";
  response.cookies.set(cookieName(request, kind), token, { httpOnly: true, sameSite: "strict", secure, path: "/", maxAge });
}

function authRoute(handler: (request: NextRequest) => Promise<Response>) {
  return async (request: NextRequest) => {
    const host = request.headers.get("host") ?? request.nextUrl.host;
    if (request.method !== "GET" && request.headers.get("origin") !== `${request.nextUrl.protocol}//${host}`) {
      return json({ error: "Request origin does not match." }, 403);
    }
    try {
      return await handler(request);
    } catch (error) {
      console.error("WordBuzz authentication failed", error instanceof Error ? error.name : "Unknown error");
      return json({ error: "Sign-in is temporarily unavailable." }, 503);
    }
  };
}

export const GET = authRoute(async (request) => {
  const sessionOnly = request.nextUrl.searchParams.get("session") === "1";
  if (sessionOnly && !cookieToken(request, "session")) return json({ profile: null });
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId || !redis) return json(sessionOnly ? { profile: null } : { clientId: null, profile: null });
  const limited = await limit(request, "auth");
  if (limited) return limited;
  const sub = await userId(request);
  if (sub) {
    const profile = await redis.eval(readProfile, [`wordbuzz:profile:${sub}`], []);
    if (profile) return json({ clientId, profile });
  }
  if (sessionOnly) return json({ profile: null });
  const existing = cookieToken(request, "nonce");
  if (existing && await redis.exists(`wordbuzz:nonce:${existing}`)) {
    return json({ clientId, nonce: existing, profile: null });
  }
  const nonce = randomBytes(32).toString("base64url");
  await redis.set(`wordbuzz:nonce:${nonce}`, 1, { ex: nonceSeconds });
  const response = json({ clientId, nonce, profile: null });
  setCookie(response, request, "nonce", nonce, nonceSeconds);
  return response;
});

export const POST = authRoute(async (request) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId || !redis) return json({ error: "Google sign-in is unavailable." }, 503);
  const limited = await limit(request, "auth");
  if (limited) return limited;
  const nonce = cookieToken(request, "nonce");
  if (!nonce) return json({ error: "Sign-in expired. Reload and try again." }, 401);
  let body: unknown;
  try {
    body = await request.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return json({ error: "Invalid JSON." }, 400);
  }
  if (!body || typeof body !== "object" || !("credential" in body) ||
      typeof body.credential !== "string" || !body.credential || body.credential.length > 16384) {
    return json({ error: "A Google credential is required." }, 400);
  }
  const identity = await googleIdentity(body.credential, clientId, nonce);
  if (!identity) return json({ error: "Google could not verify this sign-in." }, 401);
  const token = randomBytes(32).toString("base64url");
  const profile = await redis.eval(signIn, [
    `wordbuzz:profile:${identity.sub}`, `wordbuzz:nonce:${nonce}`, `wordbuzz:session:${token}`,
  ], [identity.name, identity.sub, sessionSeconds]);
  if (!profile) return json({ error: "Sign-in expired. Reload and try again." }, 401);
  const response = json({ clientId, profile });
  setCookie(response, request, "session", token, sessionSeconds);
  setCookie(response, request, "nonce", "", 0);
  return response;
});

export const DELETE = authRoute(async (request) => {
  const token = cookieToken(request, "session");
  if (token && redis) await redis.del(`wordbuzz:session:${token}`);
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const response = json({ clientId: redis && clientId ? clientId : null, profile: null });
  setCookie(response, request, "session", "", 0);
  setCookie(response, request, "nonce", "", 0);
  return response;
});
