import { GameError, isRecord } from "../app/api/game/room"
import type { BookRoom, Credit, Listed, Room } from "../app/api/game/store"
import type { RoomListing } from "../app/game"
import type { BookListing } from "../app/wordbook"
import type { Totals } from "../lib/live"

export function batchStats(before: Room | BookRoom | undefined, after: Room | BookRoom, credits: Credit[]) {
  if (before?.game === "book" || after.game === "book") return []
  if (before?.round?.phase !== "playing") return []
  const totals = new Map<string, Totals>()
  function account(userId: string) {
    const entry = totals.get(userId) ?? { userId, points: 0, words: 0, rounds: 0, wins: 0 }
    totals.set(userId, entry)
    return entry
  }
  for (const { userId, stats } of credits) {
    if ("rounds" in stats) Object.assign(account(userId), stats)
  }
  for (const player of before.players) {
    if (!player.userId || !player.wordCount) continue
    if (after.round?.phase === "playing" && after.number === before.number && after.players.some(p => p.id === player.id)) continue
    const profile = account(player.userId)
    profile.points += player.score
    profile.words += player.wordCount
  }
  return [...totals.values()]
}

export function directoryChanged(published: Listed | undefined, next: RoomListing | BookListing | null, expires: number) {
  if (!published || !next) return Boolean(published) !== Boolean(next)
  return expires - published.expires > 300_000 || JSON.stringify(published.listing) !== JSON.stringify(next)
}

export function command(message: string | ArrayBuffer) {
  if (typeof message !== "string" || message.length > 1024) throw new GameError(400, "Invalid message.")
  let body: unknown
  try {
    body = JSON.parse(message)
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
  }
  if (!isRecord(body) || typeof body.id !== "number" || !Number.isSafeInteger(body.id) || body.id < 1 ||
      typeof body.action !== "string" || !["submit", "pass", "draft", "start", "rematch", "end", "leave", "transfer", "ready", "settings", "addBot", "removeBot"].includes(body.action)) {
    throw new GameError(400, "Invalid message.")
  }
  return { id: body.id, action: body.action, body }
}

export function take(bucket: { at: number; tokens: number }, now: number, rate: number) {
  bucket.tokens = Math.min(rate * 2, bucket.tokens + Math.max(0, now - bucket.at) * rate / 1000)
  bucket.at = now
  if (bucket.tokens < 1) return false
  bucket.tokens--
  return true
}
