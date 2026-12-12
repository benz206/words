import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { test } from "bun:test"
import { NextRequest } from "next/server"
import { admit } from "../app/api/game/admission"
import { apply, createRoom, finishRound, solveBoard } from "../app/api/game/engine"
import { seal, unseal } from "../lib/live"
import { batchStats, command, take } from "../worker/rules"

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
