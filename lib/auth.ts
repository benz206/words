import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { NextRequest } from "next/server";
import { redis } from "./redis";

const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

export function cookieName(request: NextRequest, kind: "nonce" | "session") {
  const prefix = request.nextUrl.protocol === "https:" ? "__Host-" : "";
  return `${prefix}wordbuzz-${kind}`;
}

export function cookieToken(request: NextRequest, kind: "nonce" | "session") {
  const token = request.cookies.get(cookieName(request, kind))?.value;
  if (token && /^[\w-]{43}$/.test(token)) return token;
}

export async function userId(request: NextRequest): Promise<string | undefined> {
  const token = cookieToken(request, "session");
  if (!token || !redis) return;
  const session = await redis.get<{ sub: string }>(`wordbuzz:session:${token}`);
  return session?.sub;
}

export async function googleIdentity(credential: string, audience: string, nonce: string, keys: JWTVerifyGetKey = googleKeys) {
  try {
    const { payload } = await jwtVerify(credential, keys, {
      algorithms: ["RS256"],
      issuer: ["accounts.google.com", "https://accounts.google.com"],
      audience,
      maxTokenAge: "1h",
      requiredClaims: ["exp", "sub", "nonce"],
    });
    if (payload.nonce !== nonce || typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 255) return null;
    if ((Array.isArray(payload.aud) || payload.azp !== undefined) && payload.azp !== audience) return null;
    const name = typeof payload.name === "string" ? payload.name.trim().slice(0, 24).toWellFormed() : "";
    return { sub: payload.sub, name: name || "Player" };
  } catch (error) {
    if (error instanceof errors.JWSSignatureVerificationFailed || error instanceof errors.JWTClaimValidationFailed ||
        error instanceof errors.JWTExpired || error instanceof errors.JWTInvalid || error instanceof errors.JWSInvalid ||
        error instanceof errors.JOSEAlgNotAllowed || error instanceof errors.JOSENotSupported || error instanceof errors.JWKSNoMatchingKey) return null;
    throw error;
  }
}
