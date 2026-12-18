import { unseal } from "../../../../lib/live"
import { redis } from "../../../../lib/redis"
import { isRecord } from "../room"
import { maxPlayers } from "../../../game"

const credit = `
if not redis.call("SET", KEYS[1], "1", "NX", "EX", 172800) then return 0 end
for i = 2, #KEYS do
  local stats = cjson.decode(ARGV[i-1])
  for field, value in pairs(stats) do
    if value > 0 then redis.call("HINCRBY", KEYS[i], field, value) end
  end
end
return 1`

export async function POST(request: Request) {
  const secret = process.env.ROOM_SECRET
  const ticket = request.headers.get("authorization")?.match(/^Bearer ([\w.-]{1,8192})$/)?.[1]
  if (!secret || !ticket || !redis) return new Response(null, { status: 403 })
  const payload = await unseal(secret, "wordbuzz-stats", ticket)
  if (!payload || typeof payload.batch !== "string" || !Array.isArray(payload.totals) || payload.totals.length > maxPlayers) {
    return new Response(null, { status: 403 })
  }
  const keys = [`wordbuzz:batch:${payload.batch}`]
  const increments = []
  for (const entry of payload.totals) {
    if (!isRecord(entry) || typeof entry.userId !== "string") return new Response(null, { status: 400 })
    const { points, words, rounds, wins } = entry
    if (![points, words, rounds, wins].every(n => typeof n === "number" && Number.isSafeInteger(n) && n >= 0)) {
      return new Response(null, { status: 400 })
    }
    keys.push(`wordbuzz:profile:${entry.userId}`)
    increments.push({ points, words, rounds, wins })
  }
  await redis.eval(credit, keys, increments)
  return new Response(null, { status: 204 })
}
