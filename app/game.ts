export const boardSizes = [3, 4, 5];
export const maxPlayers = 12;
export const roundDurations = [60, 90, 120, 180];
export const wordFiles = ["enable1.txt", "yawl-short.txt"];
export const stingLength = 5;
export const stingMs = 5_000;

export const rulesets = {
  race: { name: "Race", summary: "Everyone scores every word they find." },
  claim: { name: "Claim", summary: "Only the first player to find a word scores it." },
  sting: { name: "Sting", summary: "Words of five or more letters stick your top rival’s tiles in honey." },
};
export type Rules = keyof typeof rulesets;

export const botLevels = {
  bumble: { name: "Bumble", summary: "Easy" },
  hornet: { name: "Hornet", summary: "Medium" },
  queen: { name: "Queen Bee", summary: "Hard" },
};
export type BotLevel = keyof typeof botLevels;

export const ruleNames = Object.keys(rulesets).filter((key): key is Rules => Object.hasOwn(rulesets, key));
export const botNames = Object.keys(botLevels).filter((key): key is BotLevel => Object.hasOwn(botLevels, key));

export type Sting = { by: string; target: string; tiles: number[]; until: number };

export type Session = {
  code: string;
  token: string;
};

export type PlayerView = {
  id: string;
  name: string;
  bot?: BotLevel;
  score: number;
  wordCount: number;
  wins: number;
};

export type Solution = {
  word: string;
  path: number[];
};

export function roundWinners(players: PlayerView[]) {
  if (players.length < 2) return [];
  const top = Math.max(...players.map(player => player.score));
  return top > 0 ? players.filter(player => player.score === top) : [];
}

export type RoomListing = {
  game?: undefined;
  code: string;
  players: number;
  rules: Rules;
  size: number;
  duration: number;
  endsAt: number | null;
};

export function rankListings(rooms: RoomListing[]) {
  return rooms
    .toSorted((a, b) => (a.endsAt ?? 0) - (b.endsAt ?? 0) || b.players - a.players || a.code.localeCompare(b.code))
    .slice(0, 50);
}

export type RoomView = {
  code: string;
  revision: number;
  settingsRevision: number;
  isPublic: boolean;
  mode: "solo" | "multi";
  phase: "lobby" | "countdown" | "playing" | "results";
  round: number;
  youId: string;
  hostId: string;
  roster: (Pick<PlayerView, "id" | "name" | "bot" | "wins"> & { ready: boolean })[];
  endsAt: number | null;
  serverNow: number;
};

export type GameView = RoomView & {
  game?: undefined;
  size: number;
  duration: number;
  rules: Rules;
  players: PlayerView[];
  activeCount: number;
  board: string[];
  found: string[];
  taken: string[];
  stings: Sting[];
  solutions: Solution[];
};

export function readiness(roster: RoomView["roster"]) {
  const humans = roster.filter(player => !player.bot);
  return { ready: humans.filter(player => player.ready).length, needed: humans.length - 1 };
}

export function wordProblem(word: string, found: string[], dictionary?: ReadonlySet<string>) {
  if (word.length < 3) return "Too short"
  if (found.includes(word)) return "Already found"
  if (dictionary && !dictionary.has(word)) return "Not a word"
}

export function previewScore(game: GameView, pending: string[]): GameView {
  const additions = pending.filter(word => !game.found.includes(word))
  if (!additions.length) return game
  const points = additions.reduce((sum, word) => sum + scoreWord(word), 0)
  const players = game.players.map(player => {
    if (player.id !== game.youId) return player
    return { ...player, score: player.score + points, wordCount: player.wordCount + additions.length }
  })
  return { ...game, players, found: [...game.found, ...additions] }
}

export function scoreWord(word: string): number {
  if (word.length < 3) return 0;
  if (word.length === 3) return 100;
  if (word.length === 4) return 400;
  if (word.length === 5) return 800;
  return 1400 + (word.length - 6) * 400;
}

export function adjacent(a: number, b: number, size = 4): boolean {
  const rows = Math.abs(Math.floor(a / size) - Math.floor(b / size));
  const columns = Math.abs((a % size) - (b % size));
  return Math.max(rows, columns) === 1;
}
