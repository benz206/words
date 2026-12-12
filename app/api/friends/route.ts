import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { cookieToken, userId } from "../../../lib/auth";
import { limit } from "../../../lib/rate-limit";
import { redis } from "../../../lib/redis";

type State = "friends" | "incoming" | "outgoing";
type Person = { code: string; name: string };
type Action = "request" | "accept" | "decline" | "cancel" | "remove";
type Mutation = { action: Action; code: string };

const register = `
local profile = redis.call('HMGET', KEYS[1], 'name', 'friendCode')
if not profile[1] then return 'missing' end
local code = profile[2]
if not code then
  code = ARGV[1]
  if not redis.call('SET', KEYS[2], cjson.encode({name = profile[1]}), 'NX') then return 'collision' end
  redis.call('HSET', KEYS[1], 'friendCode', code)
end
return cjson.encode({code = code, name = profile[1]})`;

const contacts = `
local me, other, action = ARGV[1], ARGV[2], ARGV[3]
if action ~= 'list' then
  if me == other then return 'self' end
  local state = redis.call('HGET', KEYS[1], other)
  if action == 'request' then
    if redis.call('EXISTS', KEYS[4]) == 0 then return 'unknown' end
    if state then return 'conflict' end
    if redis.call('HLEN', KEYS[1]) >= 100 or redis.call('HLEN', KEYS[2]) >= 100 then return 'full' end
    redis.call('HSET', KEYS[1], other, 'outgoing')
    redis.call('HSET', KEYS[2], me, 'incoming')
  elseif action == 'accept' then
    if state ~= 'incoming' then return 'conflict' end
    redis.call('HSET', KEYS[1], other, 'friends')
    redis.call('HSET', KEYS[2], me, 'friends')
  else
    local required = {decline = 'incoming', cancel = 'outgoing', remove = 'friends'}
    if state ~= required[action] then return 'conflict' end
    redis.call('HDEL', KEYS[1], other)
    redis.call('HDEL', KEYS[2], me)
  end
end
if redis.call('GET', KEYS[3]) ~= ARGV[4] then redis.call('SET', KEYS[3], ARGV[4]) end
local fields = redis.call('HGETALL', KEYS[1])
local result = {}
for i = 1, #fields, 2 do result[fields[i]] = fields[i + 1] end
return cjson.encode(result)`;

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function personKey(code: string) {
  return `wordbuzz:friend-code:${code}`;
}

function mutation(body: unknown): Mutation | undefined {
  if (!body || typeof body !== "object" || !("action" in body) || !("code" in body) || typeof body.code !== "string") return;
  const { action } = body;
  if (action !== "request" && action !== "accept" && action !== "decline" && action !== "cancel" && action !== "remove") return;
  const input = body.code.trim();
  if (!/^[a-zA-Z0-9]{10}$/.test(input)) return;
  return { action, code: input.toUpperCase() };
}

async function friends(request: NextRequest) {
  if (request.method === "POST") {
    const host = request.headers.get("host") ?? request.nextUrl.host;
    if (request.headers.get("origin") !== `${request.nextUrl.protocol}//${host}`) return json({ error: "Request origin does not match." }, 403);
  }
  if (!cookieToken(request, "session")) return json({ error: "Sign in to use friends." }, 401);
  if (!redis) return json({ error: "Friends are temporarily unavailable." }, 503);
  try {
    const limited = await limit(request, "auth");
    if (limited) {
      limited.headers.set("Cache-Control", "no-store");
      return limited;
    }
    const id = await userId(request);
    if (!id) return json({ error: "Sign in to use friends." }, 401);
    let change: Mutation | undefined;
    if (request.method === "POST") {
      try {
        change = mutation(await request.json());
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
      if (!change) return json({ error: "Enter a 10-character friend code and a valid action." }, 400);
    }

    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let profile: Person | "missing" | "collision";
    do {
      const candidate = Array.from(randomBytes(10), byte => alphabet[byte % alphabet.length]).join("");
      profile = await redis.eval<string[], Person | "missing" | "collision">(register,
        [`wordbuzz:profile:${id}`, personKey(candidate)], [candidate]);
    } while (profile === "collision");
    if (profile === "missing") return json({ error: "Sign in to use friends." }, 401);
    const { code, name } = profile;
    const other = change?.code ?? code;
    const result = await redis.eval<string[], Record<string, State> | "self" | "unknown" | "conflict" | "full">(contacts,
      [`wordbuzz:friends:${code}`, `wordbuzz:friends:${other}`, personKey(code), personKey(other)],
      [code, other, change?.action ?? "list", JSON.stringify({ name })]);
    if (result === "self") return json({ error: "That’s your own friend code." }, 400);
    if (result === "unknown") return json({ error: "No player has that friend code." }, 404);
    if (result === "full") return json({ error: "One of these friend lists is full." }, 409);
    if (result === "conflict") return json({ error: "That action is unavailable for this player. Refresh your friends list." }, 409);

    const lists: Record<State, Person[]> = { friends: [], incoming: [], outgoing: [] };
    const entries = Object.entries(result);
    if (entries.length) {
      const people = await redis.mget<({ name: string } | null)[]>(...entries.map(([peer]) => personKey(peer)));
      entries.forEach(([peer, state], i) => {
        const person = people[i];
        if (!person) throw new Error("Missing friend profile.");
        lists[state].push({ code: peer, name: person.name });
      });
      for (const list of Object.values(lists)) list.sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
    }
    return json({ code, ...lists });
  } catch (error) {
    console.error("Friends request failed", error instanceof Error ? error.name : "Unknown error");
    return json({ error: "Friends are temporarily unavailable." }, 503);
  }
}

export { friends as GET, friends as POST };
