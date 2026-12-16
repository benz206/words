import type { RoomListing } from "../../game";
import type { BookListing } from "../../wordbook";
import { seal } from "../../../lib/live";
import { limit } from "../../../lib/rate-limit";
import { redis } from "../../../lib/redis";
import { games } from "../game/games";

async function liveRooms(socket: string, secret: string, path: string): Promise<(RoomListing | BookListing)[]> {
  const response = await fetch(new URL(path, socket.replace(/^ws/, "http")), {
    headers: { Authorization: `Bearer ${await seal(secret, "wordbuzz-rooms", {})}` },
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Room directory answered ${response.status}`);
  const { rooms }: { rooms: (RoomListing | BookListing)[] } = await response.json();
  return rooms;
}

export async function GET(request: Request) {
  const socket = process.env.ROOM_SOCKET;
  const secret = process.env.ROOM_SECRET;
  const limited = await limit(request, "game", true);
  if (limited) {
    limited.headers.set("Cache-Control", "no-store");
    return limited;
  }
  try {
    if (Boolean(socket) !== Boolean(secret)) throw new Error("Incomplete game configuration");
    if (!socket && !redis && process.env.NODE_ENV === "production") throw new Error("Missing Redis configuration");
    const book = new URL(request.url).searchParams.get("game") === "book";
    const path = book ? "/rooms?game=book" : "/rooms";
    const local = () => book ? games.listBooks() : games.list();
    const rooms = socket && secret ? await liveRooms(socket, secret, path) : await local();
    return Response.json({ rooms }, { headers: { "Cache-Control": "public, s-maxage=2, stale-while-revalidate=5" } });
  } catch (error) {
    console.error("Public rooms request failed", error instanceof Error ? error.message : "Unknown error");
    return Response.json({ error: "Public rooms are unavailable. Try again shortly." }, {
      status: 503, headers: { "Cache-Control": "no-store" },
    });
  }
}
