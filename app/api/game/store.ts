import type { Redis } from "@upstash/redis";
import type { GameView, PlayerView, RoomListing } from "../../game.ts";

export type Player = PlayerView & {
  token: string;
  userId?: string;
  ready: boolean;
  found: string[];
  lastSeen: number;
};

export type Round = { board: string[]; endsAt: number } & (
  { phase: "playing" } | { phase: "results"; standings: PlayerView[] }
);

export type Room = {
  code: string;
  version: string;
  revision: number;
  settingsRevision: number;
  size: number;
  duration: number;
  isPublic: boolean;
  mode: GameView["mode"];
  hostId: string;
  players: Player[];
  number: number;
  round: Round | null;
};

export type Credit = { userId: string; stats: { points: number; words: 1 } | { rounds: 1; wins: number } };

export type Listed = { listing: RoomListing; expires: number };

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
  private readonly local = new Map<string, { room: Room; listed: Listed | null; expires: number }>();
  private lastCleanup = 0;

  constructor(private readonly redis?: Redis) {}

  async get(code: string, now: number): Promise<Room | null> {
    if (this.redis) return this.redis.get<Room>(`wordbuzz:room:${code}`);
    const entry = this.local.get(code);
    if (!entry || entry.expires <= now) return null;
    return structuredClone(entry.room);
  }

  async list(now: number): Promise<RoomListing[]> {
    const entries = this.redis
      ? await this.redis.eval<number[], Listed[]>(listRooms, [publicKey], [now])
      : Array.from(this.local.values(), entry => entry.listed);
    return entries.flatMap(entry => entry && entry.expires > now ? entry.listing : []);
  }

  async create(room: Room, listed: Listed | null, now: number) {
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

  async update(room: Room, listed: Listed | null, previous: string, now: number, credits: Credit[]) {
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
