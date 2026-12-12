import { randomInt, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Redis } from "@upstash/redis";
import { adjacent, roundDurationMs, scoreWord, wordFiles, type GameView, type PlayerView, type Session, type Solution } from "../../game.ts";
import { Rooms, type Credit, type Player, type Room, type Round } from "./store.ts";

type Reply = { game: GameView; session?: Session } | { ok: true };

export class GameError extends Error {
  status: number;
  retryAfterMs?: number;

  constructor(status: number, message: string, retryAfterMs?: number) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

const neighbors = Array.from({ length: 16 }, (_, cell) =>
  Array.from({ length: 16 }, (_, other) => other).filter((other) => adjacent(cell, other)),
);

let dictionary: { words: Set<string>; prefixes: Set<string> } | undefined;

function loadDictionary() {
  if (dictionary) return dictionary;
  const words = new Set<string>();
  const prefixes = new Set<string>();
  const source = wordFiles.map(file => readFileSync(join(process.cwd(), "public", file), "utf8")).join("\n");
  for (const word of source.toUpperCase().split(/\s+/)) {
    if (word.length < 3 || word.length > 16) continue;
    words.add(word);
    for (let length = 1; length < word.length; length++) {
      prefixes.add(word.slice(0, length));
    }
  }
  dictionary = { words, prefixes };
  return dictionary;
}

export function solveBoard(board: string[]): Solution[] {
  const { words, prefixes } = loadDictionary();
  const paths = new Map<string, number[]>();
  const path: number[] = [];

  function visit(cell: number, prefix: string, used: number) {
    const word = prefix + board[cell];
    path.push(cell);
    if (words.has(word) && !paths.has(word)) paths.set(word, [...path]);
    if (prefixes.has(word)) {
      const visited = used | (1 << cell);
      for (const next of neighbors[cell]) {
        if ((visited & (1 << next)) === 0) visit(next, word, visited);
      }
    }
    path.pop();
  }

  for (let cell = 0; cell < 16; cell++) visit(cell, "", 0);
  return Array.from(paths, ([word, path]) => ({ word, path })).sort(
    (a, b) => b.word.length - a.word.length || a.word.localeCompare(b.word),
  );
}

const dice = [
  "AAEEGN", "ABBJOO", "ACHOPS", "AFFKPS", "AOOTTW", "CIMOTU", "DEILRX", "DELRVY",
  "DISTTY", "EEGHNW", "EEINSU", "EHRTVW", "EIOSST", "ELRTTY", "HIMNQU", "HLNNRZ",
];

function startRound(room: Room, now: number) {
  let board: string[];
  let solutions: Solution[];
  let attempts = 0;
  do {
    board = dice.map((die) => die[randomInt(die.length)]);
    for (let i = board.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [board[i], board[j]] = [board[j], board[i]];
    }
    solutions = solveBoard(board);
    attempts++;
  } while (solutions.length < 65 && attempts < 12);
  if (solutions.length < 65) {
    board = Array.from("STARELINODESATRE");
  }
  for (const player of room.players) {
    player.found = [];
    player.score = 0;
    player.wordCount = 0;
  }
  room.number++;
  const countdownMs = room.mode === "multi" ? 4_000 : 3_000;
  room.round = { phase: "playing", board, endsAt: now + countdownMs + roundDurationMs };
}

function scores(room: Room): PlayerView[] {
  return room.players.map(({ id, name, score, wordCount }) => ({ id, name, score, wordCount }));
}

function finishRound(room: Room, round: Round) {
  room.round = { ...round, phase: "results", standings: scores(room) };
}

function isCountingDown(round: Round | null, now: number) {
  return round?.phase === "playing" && now < round.endsAt - roundDurationMs;
}

function view(room: Room, player: Player, now: number, hasResults = false): GameView {
  const round = room.round;
  return {
    code: room.code,
    revision: room.revision,
    mode: room.mode,
    phase: isCountingDown(round, now) ? "countdown" : round?.phase ?? "lobby",
    round: room.number,
    youId: player.id,
    hostId: room.hostId,
    players: round?.phase === "results" ? round.standings : scores(room),
    roster: room.players.map(({ id, name }) => ({ id, name })),
    activeCount: room.players.length,
    board: round?.board ?? [],
    endsAt: round?.endsAt ?? null,
    serverNow: now,
    found: [...player.found],
    solutions: round?.phase === "results" && !hasResults ? solveBoard(round.board) : [],
  };
}

function playerName(name: unknown): string {
  if (typeof name !== "string" || !name.trim() || name.trim().length > 24) {
    throw new GameError(400, "Use a name between 1 and 24 characters.");
  }
  if (/\p{Cc}/u.test(name)) throw new GameError(400, "Remove control characters from your name.");
  return name.trim();
}

function joinRoom(room: Room, name: string, now: number, userId?: string) {
  const token = randomUUID();
  const player: Player = { id: randomUUID(), token, userId, name, found: [], score: 0, wordCount: 0, lastSeen: now };
  if (!room.players.length) room.hostId = player.id;
  room.players.push(player);
  return { session: { code: room.code, token }, game: view(room, player, now) };
}

function removePlayer(room: Room, player: Player) {
  room.players = room.players.filter(entry => entry !== player);
  if (room.hostId === player.id) {
    const next = room.players[0];
    if (next) room.hostId = next.id;
  }
}

function expirePlayers(room: Room, now: number) {
  if (room.mode === "solo") return;
  const cutoff = now - 45_000;
  for (const player of room.players) {
    if (player.lastSeen <= cutoff) removePlayer(room, player);
  }
}

function submit(round: Round | null, player: Player, path: unknown) {
  if (round?.phase !== "playing") throw new GameError(409, "The round is over.");
  if (!Array.isArray(path) || path.length < 3 || path.length > 16) {
    throw new GameError(400, "Trace at least three letters.");
  }
  let previous: number | undefined;
  const visited = new Set<number>();
  let word = "";
  for (const cell of path) {
    if (typeof cell !== "number" || !Number.isInteger(cell) || cell < 0 || cell >= 16) {
      throw new GameError(400, "Choose letters on the board.");
    }
    if (visited.has(cell)) throw new GameError(400, "Use each tile only once.");
    if (previous !== undefined && !adjacent(previous, cell)) {
      throw new GameError(400, "Connect neighboring tiles.");
    }
    visited.add(cell);
    word += round.board[cell];
    previous = cell;
  }
  if (!loadDictionary().words.has(word)) throw new GameError(400, "Word not in the dictionary.");
  if (player.found.includes(word)) throw new GameError(409, "You already found that word.");
  player.found.push(word);
  const points = scoreWord(word);
  player.score += points;
  player.wordCount = player.found.length;
  return points;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function apply(room: Room, request: Record<string, unknown>, now: number, userId?: string): {
  reply: Reply;
  changed: boolean;
  credit?: Credit;
} {
  const action = request.action;
  const hasResults = action === "poll" && request.round === room.number && request.hasResults === true;
  const finished = room.round?.phase === "playing" && now >= room.round.endsAt;
  if (finished && room.round) finishRound(room, room.round);
  if (action === "join") {
    if (room.mode === "solo") throw new GameError(404, "Room not found.");
    const name = playerName(request.name);
    if (room.round?.phase === "playing") {
      throw new GameError(409, "This room is playing a round.", room.round.endsAt - now);
    }
    expirePlayers(room, now);
    if (room.players.length >= 8) throw new GameError(409, "This room is full.");
    return { reply: joinRoom(room, name, now, userId), changed: true };
  }
  const player = room.players.find(entry => entry.token === request.token);
  if (!player || (player.userId !== undefined && player.userId !== userId)) {
    throw new GameError(403, "Your session has ended.");
  }
  if (action === "poll" && !finished && now - player.lastSeen < 10_000 &&
    (room.mode === "solo" || room.players.every(entry => now - entry.lastSeen < 45_000))) {
    return { reply: { game: view(room, player, now, hasResults) }, changed: false };
  }
  player.lastSeen = Math.max(player.lastSeen, now);
  expirePlayers(room, now);
  if (action === "leave") {
    removePlayer(room, player);
    return { reply: { ok: true }, changed: true };
  }
  let credit: Credit | undefined;
  if (action !== "poll") {
    if (request.round !== room.number) throw new GameError(409, "The round has changed.");
    if (action === "submit") {
      if (isCountingDown(room.round, now)) throw new GameError(409, "The round has not started yet.");
      const points = submit(room.round, player, request.path);
      if (player.userId !== undefined) credit = { userId: player.userId, points };
    } else {
      if (room.hostId !== player.id) throw new GameError(403, "Only the host can do that.");
      switch (action) {
        case "transfer": {
          if (room.mode !== "multi" || room.round?.phase === "playing") {
            throw new GameError(409, "Change the host between multiplayer rounds.");
          }
          const target = room.players.find(entry => entry.id === request.playerId);
          if (!target || target.id === player.id) throw new GameError(400, "Choose another player in the room.");
          room.hostId = target.id;
          break;
        }
        case "end":
          if (room.mode !== "solo" || room.round?.phase !== "playing" || isCountingDown(room.round, now)) {
            throw new GameError(409, "Only an active solo round can end early.");
          }
          finishRound(room, room.round);
          break;
        case "start":
        case "rematch":
          if ((action === "start" && room.round) || (action === "rematch" && room.round?.phase !== "results")) {
            throw new GameError(409, "The room is not ready to start.");
          }
          if (action === "start" && room.mode === "multi" && room.players.length < 2) {
            throw new GameError(409, "Invite a second player to start.");
          }
          startRound(room, now);
          break;
        default:
          throw new GameError(400, "Unknown game action.");
      }
    }
  }
  return { reply: { game: view(room, player, now, hasResults) }, changed: true, credit };
}

export class GameStore {
  private readonly rooms: Rooms;

  constructor(redis?: Redis) {
    this.rooms = new Rooms(redis);
  }

  async dispatch(request: unknown, now = Date.now(), userId?: string): Promise<Reply> {
    if (!isRecord(request)) throw new GameError(400, "Invalid game request.");
    const action = request.action;
    if (action === "solo" || action === "create") {
      const name = playerName(request.name);
      for (;;) {
        const code = Array.from({ length: 4 }, () => String.fromCharCode(65 + randomInt(26))).join("");
        const room: Room = {
          code, version: randomUUID(), revision: 1, mode: action === "solo" ? "solo" : "multi",
          hostId: "", players: [], number: 0, round: null,
        };
        if (action === "solo") startRound(room, now);
        const reply = joinRoom(room, name, now, userId);
        if (await this.rooms.create(room, now)) return reply;
      }
    }
    if (typeof request.code !== "string" || !/^[a-z]{4}$/i.test(request.code.trim())) {
      throw new GameError(400, "Enter a four-letter room code.");
    }
    const code = request.code.trim().toUpperCase();
    for (let attempt = 0; attempt < 16; attempt++) {
      const room = await this.rooms.get(code, now);
      if (!room) throw new GameError(404, "Room not found.");
      const previous = room.version;
      const { reply, changed, credit } = apply(room, request, now, userId);
      if (!changed) return reply;
      room.version = randomUUID();
      room.revision++;
      if (await this.rooms.update(room, previous, now, credit)) {
        if ("game" in reply) reply.game.revision = room.revision;
        return reply;
      }
    }
    throw new GameError(503, "The room is busy. Try again.");
  }
}
