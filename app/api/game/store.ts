import type { Redis } from "@upstash/redis";
import type { PlayerView, RoomListing, RoomView, Rules, Sting } from "../../game.ts";
import type { BookListing, Fighter, Tile } from "../../wordbook.ts";

export type Seat = Pick<PlayerView, "id" | "name" | "bot" | "wins"> & {
  token: string;
  userId?: string;
  ready: boolean;
  lastSeen: number;
};

export type Player = PlayerView & Seat & { found: string[] };

export type BotMove = { at: number; botId: string; word: string; path: number[] };

export type Round = { board: string[]; endsAt: number } & (
  { phase: "playing"; moves: BotMove[]; stings: Sting[] } | { phase: "results"; standings: PlayerView[] }
);

type RoomBase = {
  code: string;
  version: string;
  revision: number;
  settingsRevision: number;
  isPublic: boolean;
  mode: RoomView["mode"];
  hostId: string;
  number: number;
};

export type Room = RoomBase & {
  game?: undefined;
  rules: Rules;
  size: number;
  duration: number;
  players: Player[];
  round: Round | null;
};

export type Contender = Omit<Fighter, "locked" | "spelling" | "lost" | "spent"> & Partial<Pick<Fighter, "lost" | "spent">> & {
  drawn: number;
  attack: number[] | null;
  draft?: number[];
};

export type BookRound = { fighters: Contender[]; turn: number; opensAt: number } & (
  { phase: "playing"; queue: Tile[]; endsAt: number | null } | { phase: "results"; endsAt: null }
);

export type BookRoom = RoomBase & {
  game: "book";
  players: Seat[];
  round: BookRound | null;
};

export type Credit = { userId: string; stats: { points: number; words: 1 } | { rounds: 1; wins: number } };

export type Listed = { listing: RoomListing | BookListing; expires: number };

const lifetimeSeconds = 2 * 60 * 60;
const publicKey = "wordbuzz:public";

const publish = `
if ARGV[2] == "" then
  redis.call("HDEL", KEYS[2], ARGV[1])
else
  redis.call("HSET", KEYS[2], ARGV[1], ARGV[2])
end`;

const createRoom = `
if not redis.call("SET", KEYS[1], ARGV[3], "NX", "EX", ARGV[4]) then return 0 end
${publish}
return 1`;

const updateRoom = `
local current = redis.call("GET", KEYS[1])
if not current or cjson.decode(current).version ~= ARGV[5] then return 0 end
if ARGV[3] == "" then
  redis.call("DEL", KEYS[1])
else
  redis.call("SET", KEYS[1], ARGV[3], "EX", ARGV[4])
end
${publish}
for i = 3, #KEYS do
  local stats = cjson.decode(ARGV[i + 3])
  for field, increment in pairs(stats) do
    redis.call("HINCRBY", KEYS[i], field, increment)
  end
end
return 1`;

const listRooms = `
local entries = redis.call("HGETALL", KEYS[1])
local current = {}
for i = 1, #entries, 2 do
  if cjson.decode(entries[i + 1]).expires > tonumber(ARGV[1]) then
    table.insert(current, entries[i + 1])
  else
    redis.call("HDEL", KEYS[1], entries[i])
  end
end
return current`;

export class Rooms {
  private readonly local = new Map<string, { room: Room | BookRoom; listed: Listed | null; expires: number }>();
  private lastCleanup = 0;

  constructor(private readonly redis?: Redis) {}

  async get(code: string, now: number): Promise<Room | BookRoom | null> {
    if (this.redis) return this.redis.get<Room | BookRoom>(`wordbuzz:room:${code}`);
    const entry = this.local.get(code);
    if (!entry || entry.expires <= now) return null;
    return structuredClone(entry.room);
  }

  async list(now: number): Promise<(RoomListing | BookListing)[]> {
    const entries = this.redis
      ? await this.redis.eval<number[], Listed[]>(listRooms, [publicKey], [now])
      : Array.from(this.local.values(), entry => entry.listed);
    return entries.flatMap(entry => entry && entry.expires > now ? entry.listing : []);
  }

  async create(room: Room | BookRoom, listed: Listed | null, now: number) {
    if (this.redis) {
      const result = await this.redis.eval(createRoom, [`wordbuzz:room:${room.code}`, publicKey], [
        room.code, listed ?? "", room, lifetimeSeconds,
      ]);
      return result === 1;
    }
    if (now - this.lastCleanup >= 60_000) {
      for (const [code, entry] of this.local) {
        if (entry.expires <= now) this.local.delete(code);
      }
      this.lastCleanup = now;
    }
    const entry = this.local.get(room.code);
    if (entry && entry.expires > now) return false;
    this.local.set(room.code, { room, listed, expires: now + lifetimeSeconds * 1000 });
    return true;
  }

  async update(room: Room | BookRoom, listed: Listed | null, previous: string, now: number, credits: Credit[]) {
    if (this.redis) {
      const keys = [`wordbuzz:room:${room.code}`, publicKey, ...credits.map(credit => `wordbuzz:profile:${credit.userId}`)];
      const result = await this.redis.eval(updateRoom, keys, [
        room.code, listed ?? "", room.players.length ? room : "", lifetimeSeconds, previous, ...credits.map(credit => credit.stats),
      ]);
      return result === 1;
    }
    const entry = this.local.get(room.code);
    if (!entry || entry.expires <= now || entry.room.version !== previous) return false;
    if (room.players.length) this.local.set(room.code, { room, listed, expires: now + lifetimeSeconds * 1000 });
    else this.local.delete(room.code);
    return true;
  }
}
