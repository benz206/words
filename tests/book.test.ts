import assert from "node:assert/strict"
import { randomBytes } from "node:crypto"
import { test } from "bun:test"
import { NextRequest } from "next/server"
import { admit } from "../app/api/game/admission"
import { createBookRoom } from "../app/api/game/book"
import { apply, createRoom, GameStore, listing, solveBoard } from "../app/api/game/engine"
import type { BookRoom } from "../app/api/game/store"
import { GET } from "../app/api/rooms/route"
import type { Session } from "../app/game"
import { standings, type BookView, type Tile } from "../app/wordbook"
import { unseal } from "../lib/live"
import { batchStats, command, directoryChanged } from "../worker/rules"

const letters = "STARLINGCATXXXXX"
const starling = [0, 1, 2, 3, 4, 5, 6, 7]
const star = [0, 1, 2, 3]
const cat = [8, 9, 10]
const act = [9, 8, 10]

function bookView(reply: ReturnType<typeof apply>["reply"]): BookView {
  assert("game" in reply && reply.game.game === "book")
  return structuredClone(reply.game)
}

function contender(room: BookRoom, name: string) {
  const fighter = room.round?.fighters.find(entry => entry.name === name)
  assert(fighter)
  return fighter
}

function deal(room: BookRoom, name: string, word: string, kinds: Record<number, Tile["kind"]> = {}) {
  const { board } = contender(room, name)
  Array.from(word).forEach((letter, cell) => {
    board[cell] = { id: board[cell].id, letter, kind: kinds[cell] ?? "plain" }
  })
}

function open(...names: string[]) {
  const [host, ...guests] = names
  const { room, reply } = createBookRoom("TEST", false, host, 0, undefined, true)
  const sessions = new Map([[host, reply.session]])
  for (const name of guests) {
    const joined = apply(room, { action: "join", name }, 0).reply
    assert("game" in joined && joined.session)
    sessions.set(name, joined.session)
  }
  function act(name: string, action: string, now: number, extra: object = {}) {
    return apply(room, { ...sessions.get(name), action, round: room.number, turn: room.round?.turn, ...extra }, now).reply
  }
  return {
    room,
    act,
    poll: (name: string, now: number) => bookView(act(name, "poll", now)),
    pass: (name: string, now: number) => bookView(act(name, "pass", now)),
    attack: (name: string, path: number[], now: number) => bookView(act(name, "submit", now, { path })),
  }
}

function start(...names: string[]) {
  const game = open(...names)
  game.act(names[0], "start", 0)
  for (const name of names) deal(game.room, name, letters)
  return game
}

function healths(view: BookView) {
  return view.fighters.map(fighter => fighter.health)
}

function damages(view: BookView) {
  return view.fighters.map(fighter => fighter.damage)
}

function ids(tiles: Tile[]) {
  return tiles.map(tile => tile.id)
}

test("everyone opens on the same sixteen tiles after a four second countdown", () => {
  const { act, poll, attack } = open("Ava", "Ben", "Cam")
  const opening = bookView(act("Ava", "start", 1_000))
  assert.equal(opening.phase, "countdown")
  assert.equal(opening.opensAt, 5_000)
  assert.equal(opening.endsAt, null)
  assert.deepEqual(ids(opening.fighters[0].board), [...Array(16).keys()])
  for (const { board, health } of opening.fighters) {
    assert.deepEqual(board, opening.fighters[0].board)
    assert.equal(health, 15)
  }
  assert.throws(() => attack("Ava", cat, 4_999), { status: 409 })
  assert.throws(() => act("Ava", "pass", 4_999), { status: 409 })
  assert.equal(poll("Ben", 5_000).phase, "playing")
})

test("players who spend the same tiles in any order draw the same letters, and unused tiles stay put", () => {
  const { room, attack } = start("Ava", "Ben")
  const before = structuredClone(contender(room, "Ava").board)
  attack("Ava", cat, 4_000)
  const { fighters: [ava, ben] } = attack("Ben", act, 4_001)
  assert.deepEqual(ava.board, ben.board)
  assert.deepEqual(ids(ava.board.filter((_, cell) => cat.includes(cell))), [16, 17, 18])
  assert.deepEqual(ava.board.filter((_, cell) => !cat.includes(cell)), before.filter((_, cell) => !cat.includes(cell)))
})

test("a player who spends fewer tiles meets the same letters on a later turn", () => {
  const { room, attack, pass } = start("Ava", "Ben")
  attack("Ava", starling, 4_000)
  const fast = attack("Ben", cat, 4_001).fighters[0].board.filter(tile => tile.id >= 16)
  assert.deepEqual(ids(fast), [16, 17, 18, 19, 20, 21, 22, 23])
  deal(room, "Ben", "STALK")
  pass("Ava", 9_000)
  const slow = attack("Ben", [0, 1, 2, 3, 4], 9_001).fighters[1].board.filter(tile => tile.id >= 16)
  assert.deepEqual(slow.toSorted((a, b) => a.id - b.id), fast)
})

test("the five second clock starts on the first attack, never on a pass or a later attack", () => {
  const { attack, pass, poll } = start("Ava", "Ben", "Cam", "Dee")
  for (const name of ["Ava", "Ben", "Cam", "Dee"]) assert.equal(poll(name, 30_000).endsAt, null)
  assert.equal(pass("Dee", 31_000).endsAt, null)
  assert.equal(attack("Ava", cat, 32_000).endsAt, 37_000)
  assert.equal(attack("Ben", star, 33_000).endsAt, 37_000)
  assert.equal(attack("Cam", star, 37_299).turn, 2)
})

test("missing the deadline costs the full top score and replaces the whole board", () => {
  const { attack, poll, pass } = start("Ava", "Ben")
  attack("Ava", starling, 5_000)
  assert.equal(poll("Ben", 10_299).turn, 1)
  const resolved = poll("Ben", 10_300)
  assert.equal(resolved.turn, 2)
  assert.equal(resolved.endsAt, null)
  assert.equal(resolved.opensAt, 14_300)
  assert.deepEqual(healths(resolved), [15, 7])
  assert.deepEqual(resolved.fighters[1].plays, [null])
  assert.deepEqual(ids(resolved.fighters[1].board), Array.from({ length: 16 }, (_, index) => index + 16))
  assert.throws(() => pass("Ben", 14_299), { status: 409 })
  assert.equal(pass("Ben", 14_300).turn, 2)
})

test("a poll that resolves a turn is saved, so the next turn keeps its opening time", () => {
  const { room, attack, poll } = start("Ava", "Ben")
  poll("Ben", 5_000)
  const check = (now: number) => apply(room, { token: room.players[1].token, action: "poll" }, now).changed
  attack("Ava", cat, 5_000)
  assert.equal(check(10_299), false)
  assert.equal(check(10_300), true)
  assert.equal(check(10_301), false)
  assert.equal(poll("Ben", 10_302).opensAt, 14_300)
})

test("until the turn resolves, rivals and spectators learn only that a fighter has locked in", () => {
  for (const action of ["submit", "pass"]) {
    const { room, act, poll } = start("Ava", "Ben", "Cam")
    contender(room, "Cam").health = 0
    const before = { Ben: poll("Ben", 5_000), Cam: poll("Cam", 5_000) }
    const own = bookView(act("Ava", action, 5_000, { path: starling }))
    assert.deepEqual(own.attack, action === "submit" ? starling : [])
    for (const [name, view] of Object.entries(before)) {
      assert.deepEqual(poll(name, 5_000), {
        ...view,
        endsAt: action === "submit" ? 10_000 : null,
        fighters: view.fighters.map(fighter => ({ ...fighter, locked: fighter.name === "Ava" })),
      })
      assert(!/queue|drawn|cursor/.test(JSON.stringify(poll(name, 5_000))))
    }
  }
})

test("a resolved turn reveals every word and unlocks everyone", () => {
  const { attack, poll } = start("Ava", "Ben")
  attack("Ava", starling, 5_000)
  attack("Ben", cat, 5_001)
  const view = poll("Ben", 5_002)
  const words = view.fighters.map(({ plays }) => plays.map(play => play?.tiles.map(tile => tile.letter).join("")))
  assert.deepEqual(words, [["STARLING"], ["CAT"]])
  assert.deepEqual(view.fighters.map(fighter => fighter.plays[0]?.score), [8, 3])
  assert.deepEqual(view.fighters.map(fighter => fighter.locked), [false, false])
  assert.equal(view.attack, null)
})

test("everyone below the best word loses the difference and the best word is credited with all of it", () => {
  const { room, attack } = start("Ava", "Ben", "Cam")
  contender(room, "Cam").health = 2
  attack("Ava", starling, 5_000)
  attack("Ben", star, 5_000)
  const view = attack("Cam", cat, 5_000)
  assert.deepEqual(healths(view), [15, 11, 0])
  assert.deepEqual(damages(view), [6, 0, 0])
})

test("players tied for the best word take nothing and each get full credit", () => {
  const { attack } = start("Ava", "Ben", "Cam")
  attack("Ava", star, 5_000)
  attack("Ben", star, 5_000)
  const view = attack("Cam", cat, 5_000)
  assert.deepEqual(healths(view), [15, 15, 14])
  assert.deepEqual(damages(view), [1, 1, 0])
})

test("gold tiles count double, gray tiles count nothing, and a turn without a score hurts nobody", () => {
  const { room, attack, pass } = start("Ava", "Ben")
  deal(room, "Ava", letters, { 8: "gold", 9: "gold" })
  deal(room, "Ben", letters, { 0: "gray" })
  attack("Ava", cat, 5_000)
  const first = attack("Ben", star, 5_000)
  assert.deepEqual(healths(first), [15, 13])
  deal(room, "Ava", letters, { 8: "gray", 9: "gray", 10: "gray" })
  attack("Ava", cat, 10_000)
  const second = pass("Ben", 10_000)
  assert.deepEqual(healths(second), [15, 13])
  assert.deepEqual(damages(second), [2, 0])
  assert.equal(second.fighters[0].plays[1]?.score, 0)
  assert.equal(second.fighters[1].plays[1], null)
  assert.equal(second.fighters[0].board.filter(tile => tile.letter === "X").length, 5)
})

test("a word sent for an earlier turn or match cannot spend tiles on the new board", () => {
  const { room, act, attack, poll } = start("Ava", "Ben")
  attack("Ava", star, 5_000)
  attack("Ben", star, 5_000)
  deal(room, "Ava", letters)
  const before = poll("Ava", 9_000)
  for (const stale of [{ turn: 1 }, { turn: undefined }, { round: 0 }]) {
    assert.throws(() => act("Ava", "submit", 9_000, { path: cat, ...stale }), { status: 409 })
    assert.throws(() => act("Ava", "pass", 9_000, stale), { status: 409 })
  }
  assert.deepEqual(poll("Ava", 9_000), before)
})

test("each fighter acts once a turn with distinct tiles that spell a word, adjacent or not", () => {
  const { attack, pass } = start("Ava", "Ben")
  for (const path of [[8, 9], [8, 9, 9], [8, 9, 16], [8, 9, -1], [8, 9, 1.5], [11, 12, 13], [...Array(17).keys()]]) {
    assert.throws(() => attack("Ava", path, 5_000), { status: 400 })
  }
  assert.deepEqual(attack("Ava", [8, 2, 1], 5_000).attack, [8, 2, 1])
  assert.throws(() => attack("Ava", star, 5_001), { status: 409 })
  assert.throws(() => pass("Ava", 5_001), { status: 409 })
})

test("eliminated players spectate until one survivor wins, and the summary keeps everyone's totals", () => {
  const { room, act, attack, pass, poll } = start("Ava", "Ben", "Cam")
  contender(room, "Cam").health = 5
  contender(room, "Ben").health = 9
  attack("Ava", starling, 5_000)
  attack("Ben", star, 5_000)
  const fallen = attack("Cam", cat, 5_000)
  assert.equal(fallen.phase, "playing")
  assert.deepEqual(healths(fallen), [15, 5, 0])
  assert.deepEqual(ids(fallen.fighters[2].board), [...Array(16).keys()])
  assert.throws(() => pass("Cam", 9_000), { status: 409 })
  deal(room, "Ava", letters)
  attack("Ava", starling, 9_000)
  const results = pass("Ben", 9_001)
  assert.equal(results.phase, "results")
  assert.equal(results.endsAt, null)
  assert.deepEqual(results.roster.map(player => player.wins), [1, 0, 0])
  assert.deepEqual(damages(results), [14, 0, 0])
  assert.deepEqual(results.fighters.map(fighter => fighter.plays.length), [2, 2, 1])
  assert.deepEqual(results.fighters[2].board, fallen.fighters[2].board)
  assert.deepEqual(standings(results.fighters).map(fighter => fighter.name), ["Ava", "Ben", "Cam"])
  assert.throws(() => attack("Ava", cat, 9_002), { status: 409 })
  act("Ben", "leave", 9_003)
  assert.deepEqual(poll("Cam", 9_004).fighters, results.fighters)
  const rematch = bookView(act("Ava", "rematch", 9_005))
  assert.deepEqual(rematch.fighters.map(({ name, health, damage, plays }) => [name, health, damage, plays]), [
    ["Ava", 15, 0, []], ["Cam", 15, 0, []],
  ])
  assert.equal(rematch.turn, 1)
  assert.equal(rematch.roster[0].wins, 1)
})

test("when the last undecided player leaves, the turn resolves among those who stayed", () => {
  const { act, attack, poll } = start("Ava", "Ben", "Cam")
  attack("Ava", star, 5_000)
  attack("Ben", cat, 5_000)
  act("Cam", "leave", 5_001)
  const view = poll("Ava", 5_002)
  assert.equal(view.turn, 2)
  assert.deepEqual(healths(view), [15, 14, 0])
  assert.deepEqual(damages(view), [1, 0, 0])
  assert.deepEqual(view.fighters[2].plays, [])
})

test("a match ends when only one player is left, whether the others leave or stop responding", () => {
  const left = start("Ava", "Ben")
  left.attack("Ben", cat, 5_000)
  left.act("Ava", "leave", 5_000)
  const results = left.poll("Ben", 5_001)
  assert.equal(results.phase, "results")
  assert.equal(results.hostId, results.youId)
  assert.deepEqual(results.roster.map(player => player.wins), [1])
  assert.deepEqual(healths(results), [0, 15])
  assert.deepEqual([results.attack, results.fighters[1].locked, results.fighters[1].plays], [null, false, []])
  assert.throws(() => left.act("Ben", "rematch", 5_002), { status: 409 })

  const silent = start("Ava", "Ben")
  silent.poll("Ava", 30_000)
  assert.equal(silent.poll("Ava", 44_999).phase, "playing")
  assert.equal(silent.poll("Ava", 45_000).phase, "results")
})

test("a player who was still seated at the deadline takes the hit before their seat expires", () => {
  const { attack, poll } = start("Ava", "Ben", "Cam")
  poll("Ben", 10_000)
  poll("Cam", 40_000)
  attack("Ava", starling, 41_000)
  const view = poll("Cam", 60_000)
  assert.deepEqual(view.fighters.map(fighter => fighter.plays.length), [1, 1, 1])
  assert.deepEqual(damages(view), [16, 0, 0])
  assert.deepEqual(healths(view), [15, 0, 7])
  assert.deepEqual(view.roster.map(player => player.name), ["Ava", "Cam"])
})

test("solo play takes no damage, can discard a board without a word, and ends only on request", () => {
  const { room, reply: { session, game } } = createBookRoom("SOLO", true, "Ava", 0)
  assert.equal(game.phase, "playing")
  const send = (action: string, now: number, extra: object = {}) =>
    bookView(apply(room, { ...session, action, round: room.number, turn: room.round?.turn, ...extra }, now).reply)
  const passed = send("pass", 0)
  assert.deepEqual(ids(passed.fighters[0].board), Array.from({ length: 16 }, (_, index) => index + 16))
  deal(room, "Ava", letters)
  const attacked = send("submit", 0, { path: cat })
  assert.equal(attacked.turn, 3)
  assert.equal(attacked.endsAt, null)
  assert.deepEqual([healths(attacked), damages(attacked)], [[15], [0]])
  assert.equal(send("poll", 3_600_000).phase, "playing")
  const results = send("end", 3_600_001)
  assert.equal(results.phase, "results")
  assert.deepEqual(results.fighters[0].plays.map(play => play?.score ?? null), [null, 3])
  assert.equal(results.roster[0].wins, 0)
  assert.equal(send("rematch", 3_600_002).phase, "playing")
  const { act } = start("Ava", "Ben")
  assert.throws(() => act("Ava", "end", 5_000), { status: 409 })
})

async function enter(store: GameStore, request: object) {
  const reply = await store.dispatch(request, 0)
  assert("game" in reply && reply.session)
  return reply.session
}

test("someone joining mid-match is asked to retry and gets a seat once it ends", async () => {
  const store = new GameStore()
  const host = await enter(store, { action: "create", game: "book", name: "Ava" })
  const guest = await enter(store, { action: "join", name: "Ben", code: host.code })
  await store.dispatch({ ...host, action: "start", round: 0 }, 0)
  const join = { action: "join", name: "Cam", code: host.code }
  await assert.rejects(() => store.dispatch(join, 5_000), { status: 409, retryAfterMs: 10_000 })
  await store.dispatch({ ...guest, action: "leave" }, 6_000)
  const view = bookView(await store.dispatch(join, 7_000))
  assert.equal(view.phase, "results")
  assert.deepEqual(view.fighters.map(fighter => fighter.name), ["Ava", "Ben"])
  assert.deepEqual(view.roster.map(player => player.name), ["Ava", "Cam"])
})

test("the crown, ready checks and visibility work between matches and lock during one", () => {
  const { act, poll } = open("Ava", "Ben")
  const [ava, ben] = poll("Ava", 0).roster
  const ready = { ready: true, settingsRevision: 0 }
  const hidden = { isPublic: false, settingsRevision: 0 }
  assert.deepEqual(bookView(act("Ben", "ready", 1, ready)).roster.map(player => player.ready), [false, true])
  assert.throws(() => act("Ben", "settings", 1, hidden), { status: 403 })
  const changed = bookView(act("Ava", "settings", 1, hidden))
  assert.equal(changed.isPublic, false)
  assert.equal(changed.roster[1].ready, true)
  assert.equal(bookView(act("Ava", "transfer", 2, { playerId: ben.id })).hostId, ben.id)
  assert.throws(() => act("Ava", "start", 3), { status: 403 })
  act("Ben", "start", 3)
  assert.throws(() => act("Ben", "transfer", 4, { playerId: ava.id }), { status: 409 })
  assert.throws(() => act("Ava", "ready", 4, ready), { status: 409 })
})

async function publicRooms(store: GameStore, count: number, game?: "book") {
  const sessions: Session[] = []
  for (let i = 0; i < count; i++) sessions.push(await enter(store, { action: "create", name: "Ava", isPublic: true, game }))
  return sessions
}

test("neither public list shows or crowds out the other game's rooms", async () => {
  const store = new GameStore()
  const [buzz] = await publicRooms(store, 1)
  const books = await publicRooms(store, 51, "book")
  assert.deepEqual((await store.list(1)).map(room => room.code), [buzz.code])
  assert.equal((await store.listBooks(1)).length, 50)
  await publicRooms(store, 50)
  assert.equal((await store.list(1)).length, 50)
  assert((await store.listBooks(1)).every(room => books.some(book => book.code === room.code)))
})

test("the WordBook list puts waiting rooms first, then the fullest, and gives no names", async () => {
  const store = new GameStore()
  const [playing, quiet, busy] = await publicRooms(store, 3, "book")
  for (const { code } of [playing, playing, busy]) await enter(store, { action: "join", name: "Ben", code })
  await store.dispatch({ ...playing, action: "start", round: 0 }, 0)
  assert.deepEqual(await store.listBooks(1), [
    { game: "book", code: busy.code, players: 2, playing: false },
    { game: "book", code: quiet.code, players: 1, playing: false },
    { game: "book", code: playing.code, players: 3, playing: true },
  ])
})

test("the directory hears when a match starts or ends but not about attacks and turns", () => {
  const { room, act, attack } = open("Ava", "Ben")
  const published = () => {
    const entry = listing(room)
    assert(entry)
    return { listing: entry, expires: 0 }
  }
  const waiting = published()
  act("Ava", "start", 0)
  assert(directoryChanged(waiting, listing(room), 0))
  const playing = published()
  deal(room, "Ava", letters)
  deal(room, "Ben", letters)
  attack("Ava", star, 5_000)
  attack("Ben", cat, 5_000)
  assert(!directoryChanged(playing, listing(room), 0))
  act("Ben", "leave", 5_001)
  assert.deepEqual(listing(room), { game: "book", code: "TEST", players: 1, playing: false })
})

const secret = randomBytes(32).toString("base64url")
const origin = "https://game.example"

test("the chosen game is sealed into a new room's ticket and unknown games are refused", async () => {
  const request = new NextRequest(origin + "/api/game", { headers: { origin } })
  const claims = async (body: object) => {
    const response = await admit(request, { name: "Ava", ...body }, "wss://rooms.example", secret)
    return unseal(secret, "wordbuzz-room", (await response.json()).ticket)
  }
  for (const action of ["create", "solo"]) {
    assert.equal((await claims({ action, game: "book" }))?.game, "book")
    assert.equal((await claims({ action }))?.game, undefined)
    for (const game of ["chess", "", null, 1]) {
      await assert.rejects(() => claims({ action, game }), { status: 400 })
      await assert.rejects(() => new GameStore().dispatch({ action, name: "Ava", game }), { status: 400 })
    }
  }
})

test("asking for WordBook rooms gets the Worker's WordBook list", async () => {
  const buzz = [{ code: "BUZZ", players: 1, size: 4, duration: 90, endsAt: null }]
  const book = [{ game: "book", code: "BOOK", players: 1, playing: false }]
  using worker = Bun.serve({
    port: 0,
    fetch: request => Response.json({ rooms: new URL(request.url).searchParams.get("game") === "book" ? book : buzz }),
  })
  const { ROOM_SOCKET, ROOM_SECRET } = process.env
  try {
    process.env.ROOM_SOCKET = `ws://localhost:${worker.port}`
    process.env.ROOM_SECRET = secret
    assert.deepEqual(await (await GET(new Request(origin + "/api/rooms?game=book"))).json(), { rooms: book })
    assert.deepEqual(await (await GET(new Request(origin + "/api/rooms"))).json(), { rooms: buzz })
  } finally {
    for (const [key, value] of Object.entries({ ROOM_SOCKET, ROOM_SECRET })) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})

test("player sockets may pass a turn", () => {
  assert.equal(command(JSON.stringify({ action: "pass", id: 1, turn: 1, round: 1 })).action, "pass")
})

test("a room saved before WordBook existed still plays as WordBuzz", () => {
  const { room, reply } = createRoom("TEST", true, "Ava", 0)
  const saved: typeof room = JSON.parse(JSON.stringify(room))
  assert(!("game" in saved) && saved.round)
  const [{ word, path }] = solveBoard(saved.round.board)
  const after = apply(saved, { ...reply.session, action: "submit", path, round: 1 }, 3_000).reply
  assert("game" in after && after.game.game === undefined)
  assert.deepEqual(after.game.found, [word])
})

test("a signed-in player's WordBook match adds nothing to their WordBuzz profile", () => {
  const { room, reply: { session } } = createBookRoom("TEST", false, "Ava", 0, "account")
  apply(room, { action: "join", name: "Ben" }, 0, "other")
  apply(room, { ...session, action: "start", round: 0 }, 0, "account")
  deal(room, "Ava", letters)
  contender(room, "Ben").health = 1
  const before = structuredClone(room)
  const attacked = apply(room, { ...session, action: "submit", path: cat, round: 1, turn: 1 }, 5_000, "account")
  assert.deepEqual(batchStats(before, room, attacked.credits), [])
  const playing = structuredClone(room)
  const finished = apply(room, { ...session, action: "poll" }, 11_000, "account")
  assert.equal(room.round?.phase, "results")
  assert.equal(room.players[0].wins, 1)
  assert.deepEqual(batchStats(playing, room, finished.credits), [])
})
