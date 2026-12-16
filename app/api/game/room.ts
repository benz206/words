import { botLevels, rulesets, type BotLevel, type Rules, type Session } from "../../game.ts";
import type { BookRoom, Credit, Room, Seat } from "./store.ts";

export type Reply<View> = { game: View; session?: Session } | { ok: true };
export type Applied<View> = { reply: Reply<View>; changed: boolean; credits: Credit[] };

export class GameError extends Error {
  status: number;
  retryAfterMs?: number;

  constructor(status: number, message: string, retryAfterMs?: number) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function gameChoice(value: unknown) {
  if (value !== undefined && value !== "book") throw new GameError(400, "Choose a supported game.");
  return value;
}

export function visibility(value: unknown) {
  if (value !== undefined && typeof value !== "boolean") throw new GameError(400, "Choose a private or public room.");
  return value;
}

function isKey<Table extends object>(value: unknown, table: Table): value is keyof Table {
  return typeof value === "string" && Object.hasOwn(table, value);
}

export function ruleset(value: unknown): Rules | undefined {
  if (value !== undefined && !isKey(value, rulesets)) throw new GameError(400, "Choose a supported ruleset.");
  return value;
}

export function botLevel(value: unknown): BotLevel {
  if (!isKey(value, botLevels)) throw new GameError(400, "Choose a supported bot.");
  return value;
}

export function playerName(name: unknown): string {
  if (typeof name !== "string" || !name.trim() || name.trim().length > 24) {
    throw new GameError(400, "Use a name between 1 and 24 characters.");
  }
  if (/\p{Cc}/u.test(name)) throw new GameError(400, "Remove control characters from your name.");
  return name.trim();
}

export function findPlayer<Entry extends Seat>(players: Entry[], token: unknown, userId?: string) {
  const player = players.find(entry => entry.token === token);
  if (!player || (player.userId !== undefined && player.userId !== userId)) {
    throw new GameError(403, "Your session has ended.");
  }
  return player;
}

export function recentlySeen(room: Room | BookRoom, player: Seat, now: number) {
  return now - player.lastSeen < 10_000 &&
    (room.mode === "solo" || room.players.every(entry => entry.bot || now - entry.lastSeen < 45_000));
}

export function removePlayer(room: { hostId: string; players: Seat[] }, player: Seat) {
  room.players = room.players.filter(entry => entry !== player);
  if (room.players.every(entry => entry.bot)) room.players = [];
  if (room.hostId === player.id) {
    const next = room.players.find(entry => !entry.bot);
    if (next) {
      room.hostId = next.id;
      next.ready = false;
    }
  }
}

export function expirePlayers(room: Room | BookRoom, now: number, activeToken?: unknown) {
  if (room.mode === "solo") return;
  const cutoff = now - 45_000;
  for (const player of room.players) {
    if (!player.bot && player.token !== activeToken && player.lastSeen <= cutoff) removePlayer(room, player);
  }
}

export function betweenRounds(room: Room | BookRoom, message: string) {
  if (room.mode !== "multi" || room.round?.phase === "playing") throw new GameError(409, message);
}

export function checkSettings(room: Room | BookRoom, settingsRevision: unknown) {
  betweenRounds(room, "Change readiness and settings between multiplayer rounds.");
  if (settingsRevision !== room.settingsRevision) throw new GameError(409, "Room settings have changed.");
}

export function setReady(room: Room | BookRoom, player: Seat, ready: unknown) {
  if (room.hostId === player.id) throw new GameError(403, "Only other players can mark themselves ready.");
  if (typeof ready !== "boolean") throw new GameError(400, "Choose a ready status.");
  player.ready = ready;
}

export function transferHost(room: Room | BookRoom, player: Seat, playerId: unknown) {
  betweenRounds(room, "Change the host between multiplayer rounds.");
  const target = room.players.find(entry => entry.id === playerId);
  if (!target || target.bot || target.id === player.id) throw new GameError(400, "Choose another player in the room.");
  room.hostId = target.id;
  target.ready = false;
}
