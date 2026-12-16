import { randomInt, randomUUID } from "node:crypto";
import type { RoomListing } from "../../game.ts";
import { attackSeconds, scoreTiles, spell, startingHealth, type BookListing, type BookView, type Tile } from "../../wordbook.ts";
import { dice, loadDictionary, rollDice } from "./letters.ts";
import { checkSettings, expirePlayers, findPlayer, GameError, playerName, recentlySeen, removePlayer, setReady, transferHost, visibility, type Applied } from "./room.ts";
import type { BookRoom, BookRound, Contender, Seat } from "./store.ts";

type Match = Extract<BookRound, { phase: "playing" }>;

const boardCells = 16;
const graceMs = 300;

function pauseMs(room: BookRoom) {
  return room.mode === "solo" ? 0 : 4_000;
}

function tileKind(): Tile["kind"] {
  const roll = randomInt(16);
  if (roll === 0) return "gold";
  if (roll === 1) return "gray";
  return "plain";
}

function draw(queue: Tile[], from: number, count: number) {
  while (queue.length < from + count) {
    for (const letter of rollDice(dice)) queue.push({ id: queue.length, letter, kind: tileKind() });
  }
  return queue.slice(from, from + count);
}

function startMatch(room: BookRoom, now: number) {
  const queue: Tile[] = [];
  const fighters = room.players.map(({ id, name }): Contender => ({
    id, name, health: startingHealth, damage: 0, board: draw(queue, 0, boardCells), plays: [], drawn: boardCells, attack: null,
  }));
  for (const player of room.players) player.ready = false;
  room.number++;
  room.round = { phase: "playing", fighters, queue, turn: 1, opensAt: now + pauseMs(room), endsAt: null };
}

function living(round: BookRound) {
  return round.fighters.filter(fighter => fighter.health > 0);
}

function resolveTurn(round: Match, opensAt: number) {
  const outcomes = living(round).map(fighter => {
    const cells = fighter.attack ?? [];
    const tiles = cells.map(cell => fighter.board[cell]);
    return { fighter, cells, tiles, score: scoreTiles(tiles) };
  });
  const best = Math.max(...outcomes.map(outcome => outcome.score));
  let dealt = 0;
  for (const { fighter, tiles, score } of outcomes) {
    const lost = Math.min(fighter.health, best - score);
    fighter.health -= lost;
    dealt += lost;
    fighter.plays.push(tiles.length ? { tiles, score } : null);
  }
  for (const { fighter, cells, score } of outcomes) {
    if (score === best) fighter.damage += dealt;
    fighter.attack = null;
    if (fighter.health === 0) continue;
    const spent = cells.length ? cells.toSorted((a, b) => a - b) : [...fighter.board.keys()];
    const fresh = draw(round.queue, fighter.drawn, spent.length);
    spent.forEach((cell, index) => { fighter.board[cell] = fresh[index]; });
    fighter.drawn += spent.length;
  }
  round.turn++;
  round.endsAt = null;
  round.opensAt = opensAt;
}

function finishMatch(room: BookRoom, { fighters, turn, opensAt }: Match) {
  const survivors = new Set(fighters.filter(fighter => fighter.health > 0).map(fighter => fighter.id));
  if (room.mode === "multi") {
    for (const player of room.players) {
      if (survivors.has(player.id)) player.wins++;
    }
  }
  room.round = {
    phase: "results", turn, opensAt, endsAt: null,
    fighters: fighters.map(fighter => ({ ...fighter, attack: null })),
  };
}

function advance(room: BookRoom, now: number) {
  const round = room.round;
  if (round?.phase !== "playing") return false;
  for (const fighter of round.fighters) {
    if (!room.players.some(player => player.id === fighter.id)) fighter.health = 0;
  }
  const needed = room.mode === "solo" ? 1 : 2;
  const contested = living(round).length >= needed;
  const complete = living(round).every(fighter => fighter.attack) || (round.endsAt !== null && now >= round.endsAt);
  if (contested && complete) resolveTurn(round, now + pauseMs(room));
  const over = living(round).length < needed;
  if (over) finishMatch(room, round);
  return complete || over;
}

export function settle(room: BookRoom, now: number) {
  expirePlayers(room, Math.min(room.round?.endsAt ?? now, now));
  const resolved = advance(room, now);
  expirePlayers(room, now);
  return advance(room, now) || resolved;
}

export function bookView(room: BookRoom, player: Seat, now: number): BookView {
  const round = room.round;
  const countdown = round?.phase === "playing" && round.turn === 1 && now < round.opensAt;
  const deadline = round?.endsAt ?? null;
  return {
    game: "book",
    code: room.code,
    revision: room.revision,
    settingsRevision: room.settingsRevision,
    isPublic: room.isPublic,
    mode: room.mode,
    phase: countdown ? "countdown" : round?.phase ?? "lobby",
    round: room.number,
    youId: player.id,
    hostId: room.hostId,
    roster: room.players.map(({ id, name, wins, ready }) => ({ id, name, wins, ready })),
    endsAt: deadline === null ? null : deadline - graceMs,
    serverNow: now,
    turn: round?.turn ?? 0,
    opensAt: round?.opensAt ?? 0,
    fighters: (round?.fighters ?? []).map(({ id, name, health, damage, board, plays, attack }) => (
      { id, name, health, damage, board, plays, locked: attack !== null }
    )),
    attack: round?.fighters.find(fighter => fighter.id === player.id)?.attack ?? null,
  };
}

export function bookListing({ code, isPublic, players, round }: BookRoom): BookListing | null {
  if (!isPublic || !players.length || players.length >= 8) return null;
  return { game: "book", code, players: players.length, playing: round?.phase === "playing" };
}

export function rankBooks(rooms: (RoomListing | BookListing)[]) {
  return rooms
    .filter(room => room.game === "book")
    .sort((a, b) => Number(a.playing) - Number(b.playing) || b.players - a.players || a.code.localeCompare(b.code))
    .slice(0, 50);
}

function seat(room: BookRoom, name: string, now: number, userId?: string) {
  const player: Seat = { id: randomUUID(), token: randomUUID(), userId, name, wins: 0, ready: false, lastSeen: now };
  if (!room.players.length) room.hostId = player.id;
  room.players.push(player);
  return player;
}

function welcome(room: BookRoom, player: Seat, now: number) {
  return { session: { code: room.code, token: player.token }, game: bookView(room, player, now) };
}

function chooseWord(board: Tile[], path: unknown) {
  if (!Array.isArray(path) || path.length < 3 || path.length > board.length) {
    throw new GameError(400, "Choose at least three letters.");
  }
  const cells: number[] = [];
  for (const cell of path) {
    if (typeof cell !== "number" || !Number.isInteger(cell) || cell < 0 || cell >= board.length) {
      throw new GameError(400, "Choose letters on the board.");
    }
    if (cells.includes(cell)) throw new GameError(400, "Use each tile only once.");
    cells.push(cell);
  }
  if (!loadDictionary().has(spell(cells.map(cell => board[cell])))) throw new GameError(400, "Word not in the dictionary.");
  return cells;
}

function act(round: BookRound | null, player: Seat, request: Record<string, unknown>, now: number) {
  if (round?.phase !== "playing") throw new GameError(409, "The match is over.");
  const fighter = living(round).find(entry => entry.id === player.id);
  if (!fighter) throw new GameError(409, "You are out of this match.");
  if (request.turn !== round.turn) throw new GameError(409, "The turn has changed.");
  if (now < round.opensAt) throw new GameError(409, "The turn has not started yet.");
  if (fighter.attack) throw new GameError(409, "You already locked in this turn.");
  if (request.action === "pass") {
    fighter.attack = [];
    return;
  }
  fighter.attack = chooseWord(fighter.board, request.path);
  round.endsAt ??= now + attackSeconds * 1000 + graceMs;
}

function lead(room: BookRoom, player: Seat, request: Record<string, unknown>, now: number) {
  if (room.hostId !== player.id) throw new GameError(403, "Only the host can do that.");
  switch (request.action) {
    case "transfer":
      transferHost(room, player, request.playerId);
      break;
    case "end":
      if (room.mode !== "solo" || room.round?.phase !== "playing") {
        throw new GameError(409, "Only an active solo match can end early.");
      }
      finishMatch(room, room.round);
      break;
    case "start":
    case "rematch":
      if ((request.action === "start" && room.round) || (request.action === "rematch" && room.round?.phase !== "results")) {
        throw new GameError(409, "The room is not ready to start.");
      }
      if (room.mode === "multi" && room.players.length < 2) throw new GameError(409, "Invite a second player to start.");
      startMatch(room, now);
      break;
    default:
      throw new GameError(400, "Unknown game action.");
  }
}

export function applyBook(room: BookRoom, request: Record<string, unknown>, now: number, userId?: string): Applied<BookView> {
  const action = request.action;
  if (action === "join") {
    if (room.mode === "solo") throw new GameError(404, "Room not found.");
    const name = playerName(request.name);
    settle(room, now);
    if (room.round?.phase === "playing") throw new GameError(409, "This room is playing a match.", 10_000);
    if (room.players.length >= 8) throw new GameError(409, "This room is full.");
    return { reply: welcome(room, seat(room, name, now, userId), now), changed: true, credits: [] };
  }
  const player = findPlayer(room.players, request.token, userId);
  const quiet = action === "poll" && recentlySeen(room, player, now);
  player.lastSeen = Math.max(player.lastSeen, now);
  const settled = settle(room, now);
  if (action === "leave") {
    removePlayer(room, player);
    settle(room, now);
    return { reply: { ok: true }, changed: true, credits: [] };
  }
  if (action !== "poll") {
    if (request.round !== room.number) throw new GameError(409, "The round has changed.");
    if (action === "submit" || action === "pass") {
      act(room.round, player, request, now);
      settle(room, now);
    } else if (action === "ready" || action === "settings") {
      checkSettings(room, request.settingsRevision);
      if (action === "ready") setReady(room, player, request.ready);
      else {
        if (room.hostId !== player.id) throw new GameError(403, "Only the host can change room settings.");
        room.isPublic = visibility(request.isPublic) ?? room.isPublic;
      }
    } else lead(room, player, request, now);
  }
  return { reply: { game: bookView(room, player, now) }, changed: settled || !quiet, credits: [] };
}

export function createBookRoom(code: string, solo: boolean, name: string, now: number, userId?: string, isPublic = false) {
  const room: BookRoom = {
    game: "book", code, version: randomUUID(), revision: 1, settingsRevision: 0, mode: solo ? "solo" : "multi",
    hostId: "", players: [], number: 0, round: null, isPublic: isPublic && !solo,
  };
  const player = seat(room, name, now, userId);
  if (solo) startMatch(room, now);
  return { room, reply: welcome(room, player, now) };
}
