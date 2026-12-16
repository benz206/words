export const boardSizes = [3, 4, 5];
export const roundDurations = [60, 90, 120, 180];
export const wordFiles = ["enable1.txt", "yawl-short.txt"];

export type Session = {
  code: string;
  token: string;
};

export type PlayerView = {
  id: string;
  name: string;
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
  roster: (Pick<PlayerView, "id" | "name" | "wins"> & { ready: boolean })[];
  endsAt: number | null;
  serverNow: number;
};

export type GameView = RoomView & {
  game?: undefined;
  size: number;
  duration: number;
  players: PlayerView[];
  activeCount: number;
  board: string[];
  found: string[];
  solutions: Solution[];
};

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
