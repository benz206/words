import { DurableObject } from "cloudflare:workers"
import { playBots } from "../app/api/game/bots"
import { bookView, createBookRoom, rankBooks, settle, spectates } from "../app/api/game/book"
import { apply, createBattle, createRoom, finishRound, listing, restoreDefaults, solveBoard, view } from "../app/api/game/engine"
import { loadDictionary } from "../app/api/game/letters"
import { expirePlayers, GameError } from "../app/api/game/room"
import type { BookRoom, Room, Credit, Listed } from "../app/api/game/store"
import { rankListings, type BotLevel, type RoomListing, type Rules, type Solution } from "../app/game"
import type { BookListing } from "../app/wordbook"
import { seal, unseal, type Totals } from "../lib/live"
import enable from "../public/enable1.txt"
import short from "../public/yawl-short.txt"
import { batchStats, command, directoryChanged, take } from "./rules"

type Env = {
  APP_ORIGIN: string
  ALIAS_ORIGIN?: string
  ROOM_SECRET: string
  ROOMS: DurableObjectNamespace<GameRoom>
  DIRECTORY: DurableObjectNamespace<Directory>
  CONNECTIONS: RateLimit
  CREATES: RateLimit
}

type Entry = ({ action: "create" | "solo" | "join" | "poll" } | { action: "battle"; level: BotLevel; rules?: Rules }) & {
  code: string
  game?: "book"
  name?: string
  isPublic?: boolean
  token?: string
  userId?: string
  jti: string
  exp: number
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (request.method === "GET" && url.pathname === "/rooms") {
      const ticket = request.headers.get("Authorization")?.match(/^Bearer ([\w.-]{1,2048})$/)?.[1]
      if (!ticket || !await unseal(env.ROOM_SECRET, "wordbuzz-rooms", ticket)) return new Response(null, { status: 403 })
      return Response.json({ rooms: await env.DIRECTORY.getByName("public").list(url.searchParams.get("game")) })
    }
    const origin = request.headers.get("Origin")
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket" ||
        (origin !== env.APP_ORIGIN && origin !== env.ALIAS_ORIGIN)) return new Response(null, { status: 403 })
    const key = request.headers.get("CF-Connecting-IP") ?? "local"
    if (!(await env.CONNECTIONS.limit({ key })).success) return new Response(null, { status: 429 })
    const ticket = request.headers.get("Sec-WebSocket-Protocol")?.match(/^wordbuzz,\s*([\w.-]{1,2048})$/)?.[1]
    const entry = ticket && await unseal(env.ROOM_SECRET, "wordbuzz-room", ticket)
    if (!entry || entry.origin !== origin || typeof entry.code !== "string" || !/^[A-Z]{4}$/.test(entry.code)) {
      return new Response(null, { status: 403 })
    }
    if ((entry.action === "solo" || entry.action === "create" || entry.action === "battle") && !(await env.CREATES.limit({ key })).success) {
      return new Response(null, { status: 429 })
    }
    const room = env.ROOMS.getByName(entry.code)
    return room.fetch(new Request(request, { headers: { Upgrade: "websocket", "Sec-WebSocket-Protocol": "wordbuzz",
      "X-Entry": encodeURIComponent(JSON.stringify(entry)) } }))
  },
} satisfies ExportedHandler<Env>

export class Directory extends DurableObject<Env> {
  publish(code: string, listing: RoomListing | BookListing | null, expires: number) {
    if (listing) this.ctx.storage.kv.put<Listed>(code, { listing, expires })
    else this.ctx.storage.kv.delete(code)
  }

  list(game: string | null) {
    const now = Date.now()
    const rooms: (RoomListing | BookListing)[] = []
    for (const [code, { listing, expires }] of [...this.ctx.storage.kv.list<Listed>()]) {
      if (listing.game !== "book") listing.rules ??= "race"
      if (expires > now) rooms.push(listing)
      else this.ctx.storage.kv.delete(code)
    }
    return game === "book" ? rankBooks(rooms) : rankListings(rooms.filter(room => room.game !== "book"))
  }
}

type Pending = { batch: string; totals: Totals[]; expires: number }
type State = {
  room?: Room | BookRoom
  published?: Listed
  expires: number
  used: { id: string; expires: number }[]
  pending: Pending[]
  retryAt: number
}
type Seat = { token: string; renewAt: number; moves: { at: number; tokens: number }; controls: { at: number; tokens: number }; strikes: number }

function seat(socket: WebSocket): Seat | null {
  return socket.deserializeAttachment()
}

function reject(socket: WebSocket, id: number, error: unknown) {
  if (!(error instanceof GameError)) throw error
  socket.send(JSON.stringify({ id, status: error.status, data: { error: error.message, retryAfterMs: error.retryAfterMs } }))
}

let initialized = false

export class GameRoom extends DurableObject<Env> {
  private state = this.ctx.storage.kv.get<State>("state") ?? { expires: 0, used: [], pending: [], retryAt: 0 }
  private scheduled = Infinity
  private publishing = Promise.resolve()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    if (!initialized) {
      loadDictionary(enable + "\n" + short)
      initialized = true
    }
    if (this.state.room && this.state.room.game !== "book") restoreDefaults(this.state.room)
  }

  private sockets() {
    return this.ctx.getWebSockets().filter(ws => ws.readyState === WebSocket.OPEN)
  }

  private renew(ws: WebSocket, token: string, now: number) {
    const player = this.state.room?.players.find(p => p.token === token)
    if (player) player.lastSeen = now
    ws.close(4002, "Refresh session")
    this.save()
  }

  private present(room: Room | BookRoom, now: number) {
    const online = new Set(this.sockets().map(ws => seat(ws)?.token))
    for (const player of room.players) {
      if (online.has(player.token)) player.lastSeen = now
    }
  }

  private save() {
    const { room, pending, retryAt, used, expires } = this.state
    let next = pending.length ? retryAt : Infinity
    if (room) {
      next = Math.min(next, expires)
      if (room.round?.phase === "playing") next = Math.min(next, room.round.endsAt ?? Infinity)
      if (room.game !== "book" && room.round?.phase === "playing") next = Math.min(next, room.round.moves[0]?.at ?? Infinity)
      const online = new Set<string>()
      for (const ws of this.sockets()) {
        const connection = seat(ws)
        if (!connection) continue
        online.add(connection.token)
        next = Math.min(next, connection.renewAt)
      }
      if (room.mode === "multi") {
        for (const player of room.players) {
          if (!player.bot && !online.has(player.token)) next = Math.min(next, player.lastSeen + 45_000)
        }
      }
    } else if (used.length) next = Math.min(next, Math.max(...used.map(item => item.expires)))
    if (next === Infinity) {
      this.ctx.storage.kv.delete("state")
      return
    }
    this.ctx.storage.kv.put("state", this.state)
    if (next < this.scheduled) {
      this.scheduled = next
      this.ctx.waitUntil(this.ctx.storage.setAlarm(next))
    }
  }

  private publish(room: Room | BookRoom) {
    const { published, expires } = this.state
    const next = listing(room)
    if (!directoryChanged(published, next, expires)) return
    this.state.published = next ? { listing: next, expires } : undefined
    this.publishing = this.publishing
      .then(() => this.env.DIRECTORY.getByName("public").publish(room.code, next, expires))
      .catch(error => console.error("Could not update the public room list", error))
    this.ctx.waitUntil(this.publishing)
  }

  private frame(room: Room | BookRoom, token: string | undefined, now: number, solutions: Solution[]) {
    if (room.game === "book") {
      const player = room.players.find(p => p.token === token)
      return player && bookView(room, player, now)
    }
    const player = room.players.find(p => p.token === token)
    return player && { ...view(room, player, now, true), solutions }
  }

  private update(room: Room | BookRoom, credits: Credit[], now: number, sender?: WebSocket, action?: string) {
    const before = this.state.room
    const totals = batchStats(before, room, credits)
    if (totals.length) {
      if (!this.state.pending.length) this.state.retryAt = now
      this.state.pending.push({ batch: crypto.randomUUID(), totals, expires: now + 86_400_000 })
    }
    this.state.room = room.players.length ? room : undefined
    this.state.expires = now + 7_200_000
    this.publish(room)
    this.save()
    const hasResults = before?.round?.phase === "results" && before.number === room.number
    const solutions = room.game !== "book" && room.round?.phase === "results" && !hasResults ? solveBoard(room.round.board) : []
    for (const ws of this.sockets()) {
      if (ws === sender) continue
      const game = this.frame(room, seat(ws)?.token, now, solutions)
      if (!game) ws.close(4001, "Seat expired")
      else if (action !== "draft" || room.game !== "book" || spectates(room, game.youId)) ws.send(JSON.stringify({ status: 200, data: { game } }))
    }
  }

  private advance(now: number) {
    const room = structuredClone(this.state.room)
    if (!room) return
    this.present(room, now)
    const size = room.players.length
    const credits: Credit[] = []
    const settled = room.game === "book" && settle(room, now)
    const played = room.game !== "book" && playBots(room, now)
    if (room.game !== "book" && room.round?.phase === "playing" && now >= room.round.endsAt) {
      expirePlayers(room, room.round.endsAt)
      credits.push(...finishRound(room, room.round))
    }
    expirePlayers(room, now)
    if (this.state.expires <= now) room.players = []
    if (settled || played || room.players.length !== size || room.round?.phase !== this.state.room?.round?.phase) {
      room.revision++
      this.update(room, credits, now)
    }
  }

  fetch(request: Request) {
    const entry: Entry = JSON.parse(decodeURIComponent(request.headers.get("X-Entry") ?? ""))
    const now = Date.now()
    this.advance(now)
    const { 0: client, 1: ws } = new WebSocketPair()
    this.ctx.acceptWebSocket(ws)
    try {
      this.state.used = this.state.used.filter(item => item.expires > now)
      if (entry.exp * 1000 <= now || this.state.used.some(item => item.id === entry.jti)) {
        throw new GameError(403, "Your ticket expired. Try again.")
      }
      let room = structuredClone(this.state.room)
      let reply
      if (entry.action === "create" || entry.action === "solo" || entry.action === "battle") {
        if (room || this.state.pending.length) throw new GameError(409, "Room code busy. Try again.")
        const name = entry.name ?? "You"
        const create = entry.game === "book" ? createBookRoom : createRoom
        const created = entry.action === "battle"
          ? createBattle(entry.code, name, now, entry.level, entry.rules, entry.userId)
          : create(entry.code, entry.action === "solo", name, now, entry.userId, entry.isPublic)
        room = created.room
        reply = created.reply
      } else {
        if (!room) throw new GameError(404, "Room not found.")
        this.present(room, now)
        const result = apply(room, entry, now, entry.userId)
        if (!("game" in result.reply)) throw new GameError(403, "Your session has ended.")
        reply = result.reply
        room.revision++
        reply.game.revision = room.revision
      }
      const player = room.players.find(p => p.id === reply.game.youId)
      if (!player) throw new GameError(403, "Your session has ended.")
      player.lastSeen = now
      for (const other of this.sockets()) {
        if (seat(other)?.token === player.token) other.close(4001, "Reconnected in another tab")
      }
      const renewAt = player.userId ? now + 300_000 : Infinity
      ws.serializeAttachment({ token: player.token, renewAt, moves: { at: now, tokens: 16 }, controls: { at: now, tokens: 6 }, strikes: 0 } satisfies Seat)
      this.state.used.push({ id: entry.jti, expires: entry.exp * 1000 })
      this.update(room, [], now, ws)
      ws.send(JSON.stringify({ id: 0, status: 200, data: reply }))
    } catch (error) {
      reject(ws, 0, error)
      ws.close(4000, "Cannot enter room")
    }
    return new Response(null, { status: 101, webSocket: client, headers: { "Sec-WebSocket-Protocol": "wordbuzz" } })
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    const current = seat(ws)
    if (!current || ws.readyState !== WebSocket.OPEN) return
    const now = Date.now()
    if (now >= current.renewAt) return this.renew(ws, current.token, now)
    let id = 0
    try {
      const parsed = command(message)
      id = parsed.id
      const allowed = parsed.action === "submit" || parsed.action === "draft" ? take(current.moves, now, 8) : take(current.controls, now, 3)
      if (!allowed) throw new GameError(429, "Slow down for a moment.")
      this.advance(now)
      const room = structuredClone(this.state.room)
      const player = room?.players.find(p => p.token === current.token)
      if (!room || !player) throw new GameError(403, "Your session has ended.")
      this.present(room, now)
      const { reply, credits } = apply(room, { ...parsed.body, token: player.token }, now, player.userId)
      room.revision++
      if ("game" in reply) reply.game.revision = room.revision
      current.strikes = 0
      ws.serializeAttachment(current)
      this.update(room, credits, now, ws, parsed.action)
      ws.send(JSON.stringify({ id, status: 200, data: reply }))
      if ("ok" in reply) ws.close(1000, "Left room")
    } catch (error) {
      if (error instanceof GameError && (error.status === 429 || !id)) current.strikes++
      ws.serializeAttachment(current)
      reject(ws, id, error)
      if (current.strikes >= 5) ws.close(1008, "Too many requests")
    }
  }

  webSocketClose(ws: WebSocket) {
    const token = seat(ws)?.token
    const player = this.state.room?.players.find(p => p.token === token)
    if (!player || this.sockets().some(other => other !== ws && seat(other)?.token === token)) return
    player.lastSeen = Date.now()
    this.save()
  }

  webSocketError(ws: WebSocket) {
    this.webSocketClose(ws)
  }

  async alarm() {
    const now = Date.now()
    this.scheduled = Infinity
    for (const ws of this.sockets()) {
      const connection = seat(ws)
      if (connection && connection.renewAt <= now) this.renew(ws, connection.token, now)
    }
    this.state.used = this.state.used.filter(item => item.expires > now)
    this.advance(now)
    const pending = this.state.pending[0]
    if (pending && now >= this.state.retryAt) {
      this.state.retryAt = now + 30_000
      this.save()
      if (pending.expires <= now) {
        this.ctx.storage.kv.put("undelivered:" + pending.batch, pending)
        console.error("Archived undelivered WordBuzz stats batch")
      } else {
        const ticket = await seal(this.env.ROOM_SECRET, "wordbuzz-stats", pending)
        const result = await fetch(this.env.APP_ORIGIN + "/api/game/stats", {
          method: "POST", headers: { Authorization: "Bearer " + ticket }, redirect: "error", signal: AbortSignal.timeout(5000),
        })
        if (result.status !== 204) throw new Error("Could not credit round stats")
      }
      this.state.pending.shift()
      this.state.retryAt = Date.now()
    }
    this.save()
  }
}
