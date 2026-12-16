import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { spyOn, test } from "bun:test"
import { NextRequest } from "next/server"
import { admit } from "../app/api/game/admission"
import { apply, createRoom, finishRound, listing, solveBoard } from "../app/api/game/engine"
import { GET } from "../app/api/rooms/route"
import { seal, unseal } from "../lib/live"
import { batchStats, command, directoryChanged, take } from "../worker/rules"

const secret = randomBytes(32).toString("base64url")
const origin = "https://game.example"

test("only the server can assign identity and pick a new room, and room tickets cannot credit stats", async () => {
  const request = new NextRequest(origin + "/api/game", { headers: { origin } })
  const socket = "wss://rooms.example"
  const body = { action: "create", code: "forged", name: "Guest", userId: "other" }
  const result = await admit(request, body, socket, secret)
  const { ticket } = await result.json()
  const claims = await unseal(secret, "wordbuzz-room", ticket)
  assert.match(String(claims?.code), /^[A-Z]{4}$/)
  assert.equal(claims?.userId, undefined)
  assert.equal(await unseal(secret, "wordbuzz-stats", ticket), null)
  assert.equal(await unseal(secret, "wordbuzz-room", ticket + "x"), null)
  const foreign = new NextRequest(origin + "/api/game", { headers: { origin: "https://other.example" } })
  await assert.rejects(admit(foreign, body, socket, secret), /origin/)
  await assert.rejects(admit(request, { ...body, action: "submit" }, socket, secret), /Refresh/)
})

test("a signed stats batch cannot authenticate a player", async () => {
  const ticket = await seal(secret, "wordbuzz-stats", { batch: "round", totals: [] })
  assert.equal(await unseal(secret, "wordbuzz-room", ticket), null)
})

test("a public room list ticket cannot enter a room or credit stats, and neither can read the list", async () => {
  const rooms = await seal(secret, "wordbuzz-rooms", {})
  assert(await unseal(secret, "wordbuzz-rooms", rooms))
  assert.equal(await unseal(secret, "wordbuzz-room", rooms), null)
  assert.equal(await unseal(secret, "wordbuzz-stats", rooms), null)
  for (const purpose of ["wordbuzz-room", "wordbuzz-stats"] as const) {
    assert.equal(await unseal(secret, "wordbuzz-rooms", await seal(secret, purpose, {})), null)
  }
})

test("a sealed ticket carries the host's choice to list a new room and refuses other values", async () => {
  const request = new NextRequest(origin + "/api/game", { headers: { origin } })
  const body = { action: "create", name: "Guest" }
  for (const isPublic of [true, false, undefined]) {
    const result = await admit(request, { ...body, isPublic }, "wss://rooms.example", secret)
    const { ticket } = await result.json()
    assert.equal((await unseal(secret, "wordbuzz-room", ticket))?.isPublic, isPublic)
  }
  await assert.rejects(admit(request, { ...body, isPublic: "yes" }, "wss://rooms.example", secret), { status: 400 })
})

test("a sealed ticket carries a battle's bot and ruleset into a new room and refuses unknown ones", async () => {
  const request = new NextRequest(origin + "/api/game", { headers: { origin } })
  const body = { action: "battle", name: "Guest", level: "hornet", rules: "sting", code: "forged" }
  const result = await admit(request, body, "wss://rooms.example", secret)
  const { ticket } = await result.json()
  const claims = await unseal(secret, "wordbuzz-room", ticket)
  assert.match(String(claims?.code), /^[A-Z]{4}$/)
  assert.deepEqual([claims?.action, claims?.name, claims?.level, claims?.rules], ["battle", "Guest", "hornet", "sting"])
  for (const invalid of [{ level: "wasp" }, { level: undefined }, { level: "toString" }, { rules: "chess" }]) {
    await assert.rejects(admit(request, { ...body, ...invalid }, "wss://rooms.example", secret), { status: 400 })
  }
})

test("the room list comes from the Worker over HTTP and is never cached when the Worker refuses", async () => {
  const listed = [{ code: "ABCD", players: 2, size: 4, duration: 90, endsAt: null }]
  let healthy = true
  using worker = Bun.serve({
    port: 0,
    async fetch(request) {
      const ticket = request.headers.get("authorization")?.replace("Bearer ", "") ?? ""
      const allowed = new URL(request.url).pathname === "/rooms" && await unseal(secret, "wordbuzz-rooms", ticket)
      return healthy && allowed ? Response.json({ rooms: listed }) : new Response(null, { status: 403 })
    },
  })
  const { ROOM_SOCKET, ROOM_SECRET } = process.env
  using log = spyOn(console, "error").mockImplementation(() => {})
  try {
    process.env.ROOM_SOCKET = `ws://localhost:${worker.port}`
    process.env.ROOM_SECRET = secret
    const request = new Request(origin + "/api/rooms")
    const response = await GET(request)
    assert.deepEqual(await response.json(), { rooms: listed })
    assert.match(response.headers.get("cache-control") ?? "", /s-maxage=2/)
    healthy = false
    const refused = await GET(request)
    assert.equal(refused.status, 503)
    assert.equal(refused.headers.get("cache-control"), "no-store")
    assert.equal(log.mock.calls.length, 1)
  } finally {
    for (const [key, value] of Object.entries({ ROOM_SOCKET, ROOM_SECRET })) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})

test("the directory hears about joins, rounds and an ageing entry, but never about a submitted word", () => {
  const { room, reply } = createRoom("TEST", false, "Ava", 0, undefined, true)
  const published = (now: number) => {
    const entry = listing(room)
    assert(entry)
    return { listing: entry, expires: now + 7_200_000 }
  }
  assert(directoryChanged(undefined, listing(room), 7_200_000))
  const alone = published(0)
  apply(room, { action: "join", name: "Ben" }, 1)
  assert(directoryChanged(alone, listing(room), 7_200_001))
  const waiting = published(1)
  assert(!directoryChanged(waiting, listing(room), 7_200_002))
  assert(directoryChanged(waiting, listing(room), 7_200_002 + 600_000))
  apply(room, { action: "start", round: 0, ...reply.session }, 2)
  assert(directoryChanged(waiting, listing(room), 7_200_002))
  const playing = published(2)
  assert(room.round)
  const [solution] = solveBoard(room.round.board)
  apply(room, { action: "submit", path: solution.path, round: 1, ...reply.session }, 40_000)
  assert(!directoryChanged(playing, listing(room), 7_240_000))
  room.isPublic = false
  assert(directoryChanged(playing, listing(room), 7_240_000))
  assert(!directoryChanged(undefined, listing(room), 7_240_000))
})

test("rapid submissions absorb a burst, throttle floods and recover without a minute-long lockout", () => {
  const moves = { at: 0, tokens: 16 }
  for (let i = 0; i < 16; i++) assert(take(moves, 0, 8))
  assert(!take(moves, 100, 8))
  assert(take(moves, 125, 8))
  for (let i = 1; i <= 40; i++) assert(take(moves, 125 + 125 * i, 8))
  assert(!take(moves, 5125, 8))
})

test("room admission, oversized frames and non-JSON messages are refused on player sockets", () => {
  for (const data of ["{", JSON.stringify({ action: "join", id: 1 }), JSON.stringify({ action: "poll", id: 2 }),
    JSON.stringify({ action: "submit", id: 3, path: Array(1024).fill(2) }), new ArrayBuffer(4)]) {
    assert.throws(() => command(data), /Invalid message/)
  }
})

test("a player socket can add and remove bots", () => {
  for (const action of ["addBot", "removeBot"]) {
    assert.equal(command(JSON.stringify({ action, id: 1 })).action, action)
  }
})

test("a signed-in player's points are batched on finish or exit, never per word or again after results", () => {
  const { room, reply } = createRoom("TEST", true, "Player", 0, "account")
  assert(room.round)
  const [solution] = solveBoard(room.round.board)
  const before = structuredClone(room)
  const { credits } = apply(room, { action: "submit", path: solution.path, round: 1, ...reply.session }, 4000, "account")
  assert.deepEqual(batchStats(before, room, credits), [])
  const abandoned = structuredClone(room)
  apply(abandoned, { action: "leave", ...reply.session }, 5000, "account")
  const stats = { userId: "account", points: room.players[0].score, words: 1, rounds: 0, wins: 0 }
  assert.deepEqual(batchStats(room, abandoned, []), [stats])
  const finished = structuredClone(room)
  assert(finished.round?.phase === "playing")
  const end = finishRound(finished, finished.round)
  assert.deepEqual(batchStats(room, finished, end), [{ ...stats, rounds: 1 }])
  assert.deepEqual(batchStats(finished, abandoned, []), [])
})
