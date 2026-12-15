import { base64url, EncryptJWT, errors, jwtDecrypt } from "jose"

type Purpose = "wordbuzz-room" | "wordbuzz-rooms" | "wordbuzz-stats"

export function seal(secret: string, audience: Purpose, payload: Record<string, unknown>) {
  return new EncryptJWT(payload)
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setAudience(audience).setJti(crypto.randomUUID()).setExpirationTime("30s")
    .encrypt(base64url.decode(secret))
}

export async function unseal(secret: string, audience: Purpose, ticket: string) {
  try {
    const { payload } = await jwtDecrypt(ticket, base64url.decode(secret), {
      audience, requiredClaims: ["exp", "jti"], keyManagementAlgorithms: ["dir"], contentEncryptionAlgorithms: ["A256GCM"],
    })
    return payload
  } catch (error) {
    if (error instanceof errors.JOSEError) return null
    throw error
  }
}

export type Totals = { userId: string; points: number; words: number; rounds: number; wins: number }
