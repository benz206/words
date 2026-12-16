import type { NextRequest } from "next/server";
import { userId } from "../../../lib/auth";
import { limit } from "../../../lib/rate-limit";
import { redis } from "../../../lib/redis";
import { GameError } from "./room";
import { admit } from "./admission";
import { games } from "./games";

export async function POST(request: NextRequest) {
  const socket = process.env.ROOM_SOCKET;
  const secret = process.env.ROOM_SECRET;
  if (Boolean(socket) !== Boolean(secret)) return Response.json({ error: "Incomplete game configuration." }, { status: 503 });
  if (Number(request.headers.get("content-length")) > 2048) return new Response(null, { status: 413 });
  if (!socket && !redis && process.env.NODE_ENV === "production") {
    return Response.json({ error: "The game server needs Redis configuration." }, { status: 503 });
  }
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return Response.json({ error: "Expected JSON." }, { status: 415 });
  }
  let body: unknown;
  try {
    if (!request.body) return Response.json({ error: "Expected JSON." }, { status: 400 });
    const reader = request.body.getReader();
    const bytes = new Uint8Array(2048);
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > bytes.length) {
        await reader.cancel();
        return Response.json({ error: "Request too large." }, { status: 413 });
      }
      bytes.set(value, length);
      length += value.length;
    }
    body = JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return Response.json({ error: "Invalid JSON." }, { status: 400 });
  }
  try {
    if (socket && secret) return await admit(request, body, socket, secret);
    const action = body && typeof body === "object" && "action" in body ? body.action : null;
    const lobby = action === "solo" || action === "create" || action === "battle" || action === "join";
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
