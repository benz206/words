import { randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { wordFiles } from "../../game.ts";

let dictionary: Set<string> | undefined;

export function loadDictionary(text?: string) {
  if (dictionary) return dictionary;
  const source = text ?? wordFiles.map(file => readFileSync(join(process.cwd(), "public", file), "utf8")).join("\n");
  dictionary = new Set(source.toUpperCase().split(/\s+/).filter(word => word.length >= 3 && word.length <= 25));
  return dictionary;
}

export const dice = [
  "AAEEGN", "ABBJOO", "ACHOPS", "AFFKPS", "AOOTTW", "CIMOTU", "DEILRX", "DELRVY",
  "DISTTY", "EEGHNW", "EEINSU", "EHRTVW", "EIOSST", "ELRTTY", "HIMNQU", "HLNNRZ",
];

export function rollDice(pool: string[]) {
  const board = pool.map((die) => die[randomInt(die.length)]);
  for (let i = board.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [board[i], board[j]] = [board[j], board[i]];
  }
  return board;
}
