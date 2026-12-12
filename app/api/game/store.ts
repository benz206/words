import type { Redis } from "@upstash/redis";
import type { GameView, PlayerView } from "../../game.ts";

export type Player = PlayerView & {
  token: string;
  userId?: string;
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
  mode: GameView["mode"];
  hostId: string;
  players: Player[];
  number: number;
  round: Round | null;
};

export type Credit = { userId: string; points: number };

const lifetimeSeconds = 2 * 60 * 60;

const updateRoom = `
local current = redis.call("GET", KEYS[1])
if not current or cjson.decode(current).version ~= ARGV[1] then return 0 end
if ARGV[2] == "" then
  redis.call("DEL", KEYS[1])
else
  redis.call("SET", KEYS[1], ARGV[2], "EX", ARGV[3])
end
if KEYS[2] then
  redis.call("HINCRBY", KEYS[2], "points", ARGV[4])
  redis.call("HINCRBY", KEYS[2], "words", 1)
end
return 1`;

export class Rooms {
  private readonly local = new Map<string, { room: Room; expires: number }>();
  private lastCleanup = 0;

  constructor(private readonly redis?: Redis) {}

  async get(code: string, now: number): Promise<Room | null> {
    if (this.redis) return this.redis.get<Room>(`wordbuzz:room:${code}`);
    const entry = this.local.get(code);
    if (!entry || entry.expires <= now) return null;
    return structuredClone(entry.room);
  }

  async create(room: Room, now: number) {
    if (this.redis) {
      return (await this.redis.set(`wordbuzz:room:${room.code}`, room, { nx: true, ex: lifetimeSeconds })) === "OK";
    }
    if (now - this.lastCleanup >= 60_000) {
      for (const [code, entry] of this.local) {
        if (entry.expires <= now) this.local.delete(code);
      }
      this.lastCleanup = now;
    }
    const entry = this.local.get(room.code);
    if (entry && entry.expires > now) return false;
    this.local.set(room.code, { room, expires: now + lifetimeSeconds * 1000 });
    return true;
  }

  async update(room: Room, previous: string, now: number, credit?: Credit) {
    if (this.redis) {
      const keys = [`wordbuzz:room:${room.code}`];
      if (credit) keys.push(`wordbuzz:profile:${credit.userId}`);
      const result = await this.redis.eval(updateRoom, keys, [
        previous, room.players.length ? room : "", lifetimeSeconds, credit?.points ?? 0,
      ]);
      return result === 1;
    }
    const entry = this.local.get(room.code);
    if (!entry || entry.expires <= now || entry.room.version !== previous) return false;
    if (room.players.length) this.local.set(room.code, { room, expires: now + lifetimeSeconds * 1000 });
    else this.local.delete(room.code);
    return true;
  }
}
