import type { NextRequest } from "next/server";
import { userId } from "../../../lib/auth";
import { limit } from "../../../lib/rate-limit";
import { redis } from "../../../lib/redis";
import { GameError, GameStore } from "./engine";

const games = new GameStore(redis);

export async function POST(request: NextRequest) {
  if (!redis && process.env.NODE_ENV === "production") {
    return Response.json({ error: "The game server needs Redis configuration." }, { status: 503 });
  }
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "Expected JSON." }, { status: 415 });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }
  try {
    const action = body && typeof body === "object" && "action" in body ? body.action : null;
    const lobby = action === "solo" || action === "create" || action === "join";
    const [limited, id] = await Promise.all([
      limit(request, lobby ? "lobby" : "game"),
      userId(request),
    ]);
    if (limited) return limited;
    const reply = await games.dispatch(body, Date.now(), id);
    if ("game" in reply) reply.game.serverNow = Date.now();
    return Response.json(reply, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof GameError) {
      return Response.json({ error: error.message, retryAfterMs: error.retryAfterMs }, { status: error.status });
    }
    console.error("Game request failed", error instanceof Error ? error.name : "Unknown error");
    return Response.json({ error: "Game server unavailable. Try again shortly." }, { status: 503 });
  }
}
