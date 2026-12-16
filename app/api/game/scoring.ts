import { adjacent, scoreWord, stingLength, stingMs } from "../../game.ts";
import { loadDictionary } from "./letters.ts";
import { GameError } from "./room.ts";
import type { Player, Room, Round } from "./store.ts";

export type Playing = Extract<Round, { phase: "playing" }>;

export function traceWord(board: string[], path: unknown) {
  if (!Array.isArray(path) || path.length < 3 || path.length > board.length) {
    throw new GameError(400, "Trace at least three letters.");
  }
  const cells: number[] = [];
  const size = Math.sqrt(board.length);
  for (const cell of path) {
    if (typeof cell !== "number" || !Number.isInteger(cell) || cell < 0 || cell >= board.length) {
      throw new GameError(400, "Choose letters on the board.");
    }
    if (cells.includes(cell)) throw new GameError(400, "Use each tile only once.");
    const previous = cells.at(-1);
    if (previous !== undefined && !adjacent(previous, cell, size)) {
      throw new GameError(400, "Connect neighboring tiles.");
    }
    cells.push(cell);
  }
  const word = cells.map(cell => board[cell]).join("");
  if (!loadDictionary().has(word)) throw new GameError(400, "Word not in the dictionary.");
  return { word, path: cells };
}

export function refusal(room: Room, round: Playing, player: Player, word: string, path: number[], now: number) {
  if (player.found.includes(word)) return "You already found that word.";
  if (room.rules === "claim" && room.players.some(rival => rival.found.includes(word))) {
    return "Someone already claimed that word.";
  }
  const stuck = round.stings.some(({ target, tiles, until }) => (
    target === player.id && until > now && tiles.some(tile => path.includes(tile))
  ));
  if (stuck) return "Those tiles are stuck in honey.";
}

function sting(room: Room, round: Playing, player: Player, tiles: number[], now: number) {
  round.stings = round.stings.filter(({ until }) => until > now);
  const [target] = room.players
    .filter(rival => rival !== player && !round.stings.some(active => active.target === rival.id))
    .sort((a, b) => b.score - a.score);
  if (target) round.stings.push({ by: player.id, target: target.id, tiles, until: now + stingMs });
}

export function award(room: Room, round: Playing, player: Player, word: string, path: number[], now: number) {
  const points = scoreWord(word);
  player.found.push(word);
  player.score += points;
  player.wordCount = player.found.length;
  if (room.rules === "sting" && word.length >= stingLength) sting(room, round, player, path, now);
  return points;
}
