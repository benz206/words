import { randomUUID } from "node:crypto";
import { botLevels, maxPlayers, type BotLevel, type Solution } from "../../game.ts";
import { betweenRounds, GameError } from "./room.ts";
import { award, refusal } from "./scoring.ts";
import type { BotMove, Room } from "./store.ts";

const habits: Record<BotLevel, { secondsPerWord: number; longest: number; shortness: number }> = {
  bumble: { secondsPerWord: 8, longest: 5, shortness: 2.5 },
  hornet: { secondsPerWord: 4, longest: 6, shortness: 1.6 },
  queen: { secondsPerWord: 2, longest: 8, shortness: 1.2 },
};

export function addBot(room: Room, level: BotLevel) {
  betweenRounds(room, "Change bots between multiplayer rounds.");
  if (room.players.length >= maxPlayers) throw new GameError(409, "This room is full.");
  const base = botLevels[level].name;
  const taken = room.players.filter(player => player.bot).map(player => player.name);
  let name = base;
  for (let copy = 2; taken.includes(name); copy++) name = `${base} ${copy}`;
  room.players.push({
    id: randomUUID(), token: randomUUID(), name, bot: level, found: [], score: 0, wordCount: 0, wins: 0, ready: false, lastSeen: 0,
  });
}

export function removeBot(room: Room, playerId: unknown) {
  betweenRounds(room, "Change bots between multiplayer rounds.");
  const bot = room.players.find(player => player.bot && player.id === playerId);
  if (!bot) throw new GameError(400, "Choose a bot in the room.");
  room.players = room.players.filter(player => player !== bot);
}

export function planMoves(room: Room, solutions: Solution[], opensAt: number): BotMove[] {
  return room.players.flatMap(({ id, bot }) => {
    if (!bot) return [];
    const { secondsPerWord, longest, shortness } = habits[bot];
    return solutions
      .filter(({ word }) => word.length <= longest)
      .map(solution => ({ ...solution, order: -Math.log(1 - Math.random()) * shortness ** solution.word.length }))
      .sort((a, b) => a.order - b.order)
      .slice(0, Math.floor((room.duration - 1) / secondsPerWord))
      .map(({ word, path }, index) => ({
        at: opensAt + (1 + Math.floor((index + Math.random()) * secondsPerWord)) * 1000, botId: id, word, path,
      }));
  }).sort((a, b) => a.at - b.at);
}

export function playBots(room: Room, now: number) {
  const round = room.round;
  if (round?.phase !== "playing") return false;
  const due = round.moves.filter(move => move.at <= now);
  round.moves = round.moves.slice(due.length);
  for (const { at, botId, word, path } of due) {
    const bot = room.players.find(player => player.id === botId);
    if (bot && !refusal(room, round, bot, word, path, at)) award(room, round, bot, word, path, at);
  }
  return due.length > 0;
}
