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

const dice = [
  "AAEEGN", "ABBJOO", "ACHOPS", "AFFKPS", "AOOTTW", "CIMOTU", "DEILRX", "DELRVY",
  "DISTTY", "EEGHNW", "EEINSU", "EHRTVW", "EIOSST", "ELRTTY", "HIMNQU", "HLNNRZ",
];

function rollDice(pool: string[]) {
  const board = pool.map((die) => die[randomInt(die.length)]);
  for (let i = board.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [board[i], board[j]] = [board[j], board[i]];
  }
  return board;
}

export function isBalanced(board: string[], size: number) {
  const counts = new Map<string, number>();
  for (const letter of board) counts.set(letter, (counts.get(letter) ?? 0) + 1);
  const vowels = [..."AEIOU"].reduce((total, vowel) => total + (counts.get(vowel) ?? 0), 0);
  return vowels >= Math.floor(board.length / 4) && Math.max(...counts.values()) < size;
}

export function rollBoard(size: number) {
  const cells = size ** 2;
  const pool = cells > dice.length ? [...dice, ...dice] : dice;
  let board: string[];
  do {
    board = rollDice(pool).slice(0, cells);
  } while (!isBalanced(board, size));
  return board;
}
