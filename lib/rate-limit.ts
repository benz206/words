import { createHash } from "node:crypto"
import { redis } from "./redis"

const budgets = { auth: 30, lobby: 30, game: 1800 }

const countRequest = `
  local count = redis.call("INCR", KEYS[1])
  if count == 1 then redis.call("EXPIRE", KEYS[1], 60) end
  return count
`

export async function limit(request: Request, scope: keyof typeof budgets) {
  if (!redis) return null
  const forwarded = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim()
  const address = forwarded || request.headers.get("x-real-ip") || "local"
  const id = createHash("sha256").update(address).digest("hex")
  const minute = Math.floor(Date.now() / 60_000)
  const key = `wordbuzz:limit:${scope}:${id}:${minute}`
  const count = await redis.eval(countRequest, [key], [])
  if (typeof count !== "number") throw new Error("Unexpected rate limit response.")
  if (count <= budgets[scope]) return null
  return Response.json({ error: "Too many requests. Try again shortly." }, {
    status: 429,
    headers: { "Retry-After": String(60 - Math.floor(Date.now() / 1000) % 60) },
  })
}
