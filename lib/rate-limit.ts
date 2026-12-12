import { createHash } from "node:crypto"
import { redis } from "./redis"

const budgets = { auth: 30, lobby: 30, game: 1800 }
const recent = new Map<string, number>()
let windowMinute = 0

const countRequest = `
  local count = redis.call("INCR", KEYS[1])
  if count == 1 then redis.call("EXPIRE", KEYS[1], 60) end
  return count
`

export async function limit(request: Request, scope: keyof typeof budgets, localOnly = false) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim()
  const address = forwarded || request.headers.get("x-real-ip") || "local"
  const id = createHash("sha256").update(address).digest("hex")
  const minute = Math.floor(Date.now() / 60_000)
  const key = `wordbuzz:limit:${scope}:${id}:${minute}`
  if (windowMinute !== minute) {
    recent.clear()
    windowMinute = minute
  }
  const count = (recent.get(key) ?? 0) + 1
  if (recent.size < 10_000 || recent.has(key)) recent.set(key, count)
  if (count <= budgets[scope]) {
    if (localOnly || !redis) return null
    const total = await redis.eval(countRequest, [key], [])
    if (typeof total !== "number") throw new Error("Unexpected rate limit response.")
    if (total <= budgets[scope]) return null
    if (recent.has(key)) recent.set(key, budgets[scope])
  }
  return Response.json({ error: "Too many requests. Try again shortly." }, {
    status: 429,
    headers: { "Retry-After": String(60 - Math.floor(Date.now() / 1000) % 60) },
  })
}
