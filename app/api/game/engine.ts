import { randomInt, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Redis } from "@upstash/redis";
import { adjacent, boardSizes, rankListings, roundDurations, roundWinners, scoreWord, wordFiles, type GameView, type PlayerView, type RoomListing, type Session, type Solution } from "../../game.ts";
import { Rooms, type Credit, type Listed, type Player, type Room, type Round } from "./store.ts";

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

const defaultSettings = { size: 4, duration: 90, settingsRevision: 0 };

let dictionary: Set<string> | undefined;
let solverPrefixes: Set<string> | undefined;

export function loadDictionary(text?: string) {
  if (dictionary) return dictionary;
  const source = text ?? wordFiles.map(file => readFileSync(join(process.cwd(), "public", file), "utf8")).join("\n");
  dictionary = new Set(source.toUpperCase().split(/\s+/).filter(word => word.length >= 3 && word.length <= 25));
  return dictionary;
}

function loadPrefixes(words: Set<string>) {
  if (solverPrefixes) return solverPrefixes;
  const prefixes = new Set<string>();
  for (const word of words) {
    for (let length = 1; length < word.length; length++) {
      prefixes.add(word.slice(0, length));
    }
  }
  solverPrefixes = prefixes;
  return prefixes;
}

export function solveBoard(board: string[]): Solution[] {
  const words = loadDictionary();
  const prefixes = loadPrefixes(words);
  const paths = new Map<string, number[]>();
  const path: number[] = [];
  const size = Math.sqrt(board.length);
  const cells = board.map((_, cell) => cell);
  const neighbors = cells.map(cell => cells.filter(other => adjacent(cell, other, size)));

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

  for (const cell of cells) visit(cell, "", 0);
  return Array.from(paths, ([word, path]) => ({ word, path })).sort(
    (a, b) => b.word.length - a.word.length || a.word.localeCompare(b.word),
  );
}

const dice = [
  "AAEEGN", "ABBJOO", "ACHOPS", "AFFKPS", "AOOTTW", "CIMOTU", "DEILRX", "DELRVY",
  "DISTTY", "EEGHNW", "EEINSU", "EHRTVW", "EIOSST", "ELRTTY", "HIMNQU", "HLNNRZ",
];

function startRound(room: Room, now: number) {
  const cells = room.size ** 2;
  const pool = cells > dice.length ? [...dice, ...dice] : dice;
  const minSolutions = room.size === 3 ? 12 : 65;
  let board: string[];
  let solutions: Solution[];
  let attempts = 0;
  do {
    board = pool.map((die) => die[randomInt(die.length)]);
    for (let i = board.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [board[i], board[j]] = [board[j], board[i]];
    }
    board.length = cells;
    solutions = solveBoard(board);
    attempts++;
  } while (solutions.length < minSolutions && attempts < 12);
  if (solutions.length < minSolutions) {
    board = Array.from("STARELINODESATRE".repeat(2).slice(0, cells));
  }
  for (const player of room.players) {
    player.found = [];
    player.score = 0;
    player.wordCount = 0;
    player.ready = false;
  }
  room.number++;
  const countdownMs = room.mode === "multi" ? 4_000 : 3_000;
  room.round = { phase: "playing", board, endsAt: now + countdownMs + room.duration * 1000 };
}

function scores(room: Room): PlayerView[] {
  return room.players.map(({ id, name, score, wordCount, wins }) => ({ id, name, score, wordCount, wins }));
}

export function finishRound(room: Room, round: Extract<Round, { phase: "playing" }>): Credit[] {
  const winners = new Set(room.mode === "multi" ? roundWinners(room.players) : []);
  const accounts = new Map<string, boolean>();
  for (const player of room.players) {
    const won = winners.has(player);
    if (won) player.wins++;
    if (player.userId !== undefined) {
      accounts.set(player.userId, won || accounts.get(player.userId) === true);
    }
  }
  room.round = { ...round, phase: "results", standings: scores(room) };
  return Array.from(accounts, ([userId, won]) => ({ userId, stats: { rounds: 1, wins: Number(won) } }));
}

function isCountingDown(room: Room, now: number) {
  return room.round?.phase === "playing" && now < room.round.endsAt - room.duration * 1000;
}

export function view(room: Room, player: Player, now: number, hasResults = false): GameView {
  const round = room.round;
  return {
    code: room.code,
    revision: room.revision,
    settingsRevision: room.settingsRevision,
    size: room.size,
    duration: room.duration,
    isPublic: room.isPublic,
    mode: room.mode,
    phase: isCountingDown(room, now) ? "countdown" : round?.phase ?? "lobby",
    round: room.number,
    youId: player.id,
    hostId: room.hostId,
    players: round?.phase === "results" ? round.standings : scores(room),
    roster: room.players.map(({ id, name, wins, ready }) => ({ id, name, wins, ready })),
    activeCount: room.players.length,
    board: round?.board ?? [],
    endsAt: round?.endsAt ?? null,
    serverNow: now,
    found: [...player.found],
    solutions: round?.phase === "results" && !hasResults ? solveBoard(round.board) : [],
  };
}

export function listing(room: Room): RoomListing | null {
  const { code, size, duration, round, players } = room;
  if (!room.isPublic || !players.length || players.length >= 8) return null;
  return { code, players: players.length, size, duration, endsAt: round?.phase === "playing" ? round.endsAt : null };
}

function listed(room: Room): Listed | null {
  const entry = listing(room);
  return entry && { listing: entry, expires: Math.max(...room.players.map(player => player.lastSeen)) + 45_000 };
}

export function visibility(value: unknown) {
  if (value !== undefined && typeof value !== "boolean") throw new GameError(400, "Choose a private or public room.");
  return value;
}

export function playerName(name: unknown): string {
  if (typeof name !== "string" || !name.trim() || name.trim().length > 24) {
    throw new GameError(400, "Use a name between 1 and 24 characters.");
  }
  if (/\p{Cc}/u.test(name)) throw new GameError(400, "Remove control characters from your name.");
  return name.trim();
}

function joinRoom(room: Room, name: string, now: number, userId?: string) {
  const token = randomUUID();
  const player: Player = { id: randomUUID(), token, userId, name, found: [], score: 0, wordCount: 0, wins: 0, ready: false, lastSeen: now };
  if (!room.players.length) room.hostId = player.id;
  room.players.push(player);
  return { session: { code: room.code, token }, game: view(room, player, now) };
}

function removePlayer(room: Room, player: Player) {
  room.players = room.players.filter(entry => entry !== player);
  if (room.hostId === player.id) {
    const next = room.players[0];
    if (next) {
      room.hostId = next.id;
      next.ready = false;
    }
  }
}

export function expirePlayers(room: Room, now: number, activeToken?: unknown) {
  if (room.mode === "solo") return;
  const cutoff = now - 45_000;
  for (const player of room.players) {
    if (player.token !== activeToken && player.lastSeen <= cutoff) removePlayer(room, player);
  }
}

function submit(round: Round | null, player: Player, path: unknown) {
  if (round?.phase !== "playing") throw new GameError(409, "The round is over.");
  if (!Array.isArray(path) || path.length < 3 || path.length > round.board.length) {
    throw new GameError(400, "Trace at least three letters.");
  }
  let previous: number | undefined;
  const visited = new Set<number>();
  let word = "";
  const size = Math.sqrt(round.board.length);
  for (const cell of path) {
    if (typeof cell !== "number" || !Number.isInteger(cell) || cell < 0 || cell >= round.board.length) {
      throw new GameError(400, "Choose letters on the board.");
    }
    if (visited.has(cell)) throw new GameError(400, "Use each tile only once.");
    if (previous !== undefined && !adjacent(previous, cell, size)) {
      throw new GameError(400, "Connect neighboring tiles.");
    }
    visited.add(cell);
    word += round.board[cell];
    previous = cell;
  }
  if (!loadDictionary().has(word)) throw new GameError(400, "Word not in the dictionary.");
  if (player.found.includes(word)) throw new GameError(409, "You already found that word.");
  player.found.push(word);
  const points = scoreWord(word);
  player.score += points;
  player.wordCount = player.found.length;
  return points;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function apply(room: Room, request: Record<string, unknown>, now: number, userId?: string): {
  reply: Reply;
  changed: boolean;
  credits: Credit[];
} {
  const action = request.action;
  const hasResults = room.round?.phase === "results" && request.round === room.number && request.hasResults === true;
  const round = room.round;
  const finished = round?.phase === "playing" && now >= round.endsAt;
  if (finished) expirePlayers(room, round.endsAt, action === "join" ? undefined : request.token);
  let credits = finished ? finishRound(room, round) : [];
  if (action === "join") {
    if (room.mode === "solo") throw new GameError(404, "Room not found.");
    const name = playerName(request.name);
    if (room.round?.phase === "playing") {
      throw new GameError(409, "This room is playing a round.", room.round.endsAt - now);
    }
    expirePlayers(room, now);
    if (room.players.length >= 8) throw new GameError(409, "This room is full.");
    return { reply: joinRoom(room, name, now, userId), changed: true, credits };
  }
  const player = room.players.find(entry => entry.token === request.token);
  if (!player || (player.userId !== undefined && player.userId !== userId)) {
    throw new GameError(403, "Your session has ended.");
  }
  if (action === "poll" && !finished && now - player.lastSeen < 10_000 &&
    (room.mode === "solo" || room.players.every(entry => now - entry.lastSeen < 45_000))) {
    return { reply: { game: view(room, player, now, hasResults) }, changed: false, credits };
  }
  player.lastSeen = Math.max(player.lastSeen, now);
  expirePlayers(room, now);
  if (action === "leave") {
    removePlayer(room, player);
    return { reply: { ok: true }, changed: true, credits };
  }
  if (action !== "poll") {
    if (request.round !== room.number) throw new GameError(409, "The round has changed.");
    if (action === "submit") {
      if (isCountingDown(room, now)) throw new GameError(409, "The round has not started yet.");
      const points = submit(room.round, player, request.path);
      if (player.userId !== undefined) credits.push({ userId: player.userId, stats: { points, words: 1 } });
    } else if (action === "ready" || action === "settings") {
      if (room.mode !== "multi" || room.round?.phase === "playing") {
        throw new GameError(409, "Change readiness and settings between multiplayer rounds.");
      }
      if (request.settingsRevision !== room.settingsRevision) throw new GameError(409, "Room settings have changed.");
      if (action === "ready") {
        if (room.hostId === player.id) throw new GameError(403, "Only other players can mark themselves ready.");
        if (typeof request.ready !== "boolean") throw new GameError(400, "Choose a ready status.");
        player.ready = request.ready;
      } else {
        if (room.hostId !== player.id) throw new GameError(403, "Only the host can change room settings.");
        const { size, duration } = request;
        if (typeof size !== "number" || !boardSizes.includes(size)) throw new GameError(400, "Choose a supported board size.");
        if (typeof duration !== "number" || !roundDurations.includes(duration)) throw new GameError(400, "Choose a supported round time.");
        room.isPublic = visibility(request.isPublic) ?? room.isPublic;
        if (size !== room.size || duration !== room.duration) {
          room.size = size;
          room.duration = duration;
          room.settingsRevision++;
          for (const member of room.players) member.ready = false;
        }
      }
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
          target.ready = false;
          break;
        }
        case "end":
          if (room.mode !== "solo" || room.round?.phase !== "playing" || isCountingDown(room, now)) {
            throw new GameError(409, "Only an active solo round can end early.");
          }
          credits = finishRound(room, room.round);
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
  return { reply: { game: view(room, player, now, hasResults) }, changed: true, credits };
}

export function roomCode() {
  return Array.from({ length: 4 }, () => String.fromCharCode(65 + randomInt(26))).join("");
}

export function createRoom(code: string, solo: boolean, name: string, now: number, userId?: string, isPublic = false) {
  const room: Room = {
    code, version: randomUUID(), revision: 1, mode: solo ? "solo" : "multi",
    hostId: "", players: [], number: 0, round: null, ...defaultSettings,
    isPublic: isPublic && !solo,
  };
  if (solo) startRound(room, now);
  return { room, reply: joinRoom(room, name, now, userId) };
}

export class GameStore {
  private readonly rooms: Rooms;

  constructor(redis?: Redis) {
    this.rooms = new Rooms(redis);
  }

  async list(now = Date.now()) {
    return rankListings(await this.rooms.list(now));
  }

  async dispatch(request: unknown, now = Date.now(), userId?: string): Promise<Reply> {
    if (!isRecord(request)) throw new GameError(400, "Invalid game request.");
    const action = request.action;
    if (action === "solo" || action === "create") {
      const name = playerName(request.name);
      const isPublic = visibility(request.isPublic);
      for (;;) {
        const { room, reply } = createRoom(roomCode(), action === "solo", name, now, userId, isPublic);
        if (await this.rooms.create(room, listed(room), now)) return reply;
      }
    }
    if (typeof request.code !== "string" || !/^[a-z]{4}$/i.test(request.code.trim())) {
      throw new GameError(400, "Enter a four-letter room code.");
    }
    const code = request.code.trim().toUpperCase();
    for (let attempt = 0; attempt < 16; attempt++) {
      const room = await this.rooms.get(code, now);
      if (!room) throw new GameError(404, "Room not found.");
      room.size ??= defaultSettings.size;
      room.duration ??= defaultSettings.duration;
      room.settingsRevision ??= defaultSettings.settingsRevision;
      room.isPublic ??= false;
      for (const player of room.players) {
        player.wins ??= 0;
        player.ready ??= false;
      }
      if (room.round?.phase === "results") {
        for (const player of room.round.standings) player.wins ??= 0;
      }
      const previous = room.version;
      const { reply, changed, credits } = apply(room, request, now, userId);
      if (!changed) return reply;
      room.version = randomUUID();
      room.revision++;
      if (await this.rooms.update(room, listed(room), previous, now, credits)) {
        if ("game" in reply) reply.game.revision = room.revision;
        return reply;
      }
    }
    throw new GameError(503, "The room is busy. Try again.");
  }
}
