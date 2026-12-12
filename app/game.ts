export const roundDurationMs = 90_000;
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
};

export type Solution = {
  word: string;
  path: number[];
};

export type GameView = {
  code: string;
  revision: number;
  mode: "solo" | "multi";
  phase: "lobby" | "countdown" | "playing" | "results";
  round: number;
  youId: string;
  hostId: string;
  players: PlayerView[];
  roster: Pick<PlayerView, "id" | "name">[];
  activeCount: number;
  board: string[];
  endsAt: number | null;
  serverNow: number;
  found: string[];
  solutions: Solution[];
};

export function wordProblem(word: string, found: string[], dictionary?: ReadonlySet<string>) {
  if (word.length < 3) return "Too short"
  if (found.includes(word)) return "Already found"
  if (dictionary && !dictionary.has(word)) return "Not a word"
}

export function scoreWord(word: string): number {
  if (word.length < 3) return 0;
  if (word.length === 3) return 100;
  if (word.length === 4) return 400;
  if (word.length === 5) return 800;
  return 1400 + (word.length - 6) * 400;
}

export function adjacent(a: number, b: number): boolean {
  const rows = Math.abs(Math.floor(a / 4) - Math.floor(b / 4));
  const columns = Math.abs((a % 4) - (b % 4));
  return Math.max(rows, columns) === 1;
}
