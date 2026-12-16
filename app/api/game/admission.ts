import type { NextRequest } from "next/server"
import { cookieToken, userId } from "../../../lib/auth"
import { seal } from "../../../lib/live"
import { limit } from "../../../lib/rate-limit"
import { roomCode } from "./engine"
import { botLevel, gameChoice, GameError, isRecord, playerName, ruleset, visibility } from "./room"

export async function admit(request: NextRequest, body: unknown, socket: string, secret: string) {
  const host = request.headers.get("host") ?? request.nextUrl.host
  const origin = request.headers.get("origin")
  if (origin !== `${request.nextUrl.protocol}//${host}`) throw new GameError(403, "Request origin does not match.")
  if (!isRecord(body)) throw new GameError(400, "Invalid game request.")
  const { action, token } = body
  const creating = action === "create" || action === "solo" || action === "battle"
  if (!creating && action !== "join" && action !== "poll") throw new GameError(400, "Refresh to play the latest version.")
  const code = creating ? roomCode() : body.code
  if (typeof code !== "string" || !/^[a-z]{4}$/i.test(code.trim())) throw new GameError(400, "Enter a four-letter room code.")
  if (action === "poll" && (typeof token !== "string" || !/^[a-f0-9-]{36}$/.test(token))) {
    throw new GameError(403, "Your session has ended.")
  }
  const entry = action === "poll" ? { token } : { name: playerName(body.name), isPublic: visibility(body.isPublic) }
  const battle = action === "battle" ? { level: botLevel(body.level), rules: ruleset(body.rules) } : undefined
  const game = creating ? gameChoice(body.game) : undefined
  const limited = await limit(request, "lobby", !cookieToken(request, "session"))
  if (limited) return limited
  const ticket = await seal(secret, "wordbuzz-room", {
    code: code.trim().toUpperCase(), action, game, ...entry, ...battle, userId: await userId(request), origin,
  })
  return Response.json({ socket, ticket }, { headers: { "Cache-Control": "no-store" } })
}
