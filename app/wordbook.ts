import type { RoomView } from "./game"

export const startingHealth = 15
export const attackSeconds = 5

const tileScores = { plain: 1, gold: 2, gray: 0 }

export type Tile = { id: number; letter: string; kind: keyof typeof tileScores }
export type Play = { tiles: Tile[]; score: number }

export type Fighter = {
  id: string
  name: string
  health: number
  damage: number
  board: Tile[]
  plays: (Play | null)[]
  locked: boolean
}

export type BookView = RoomView & {
  game: "book"
  turn: number
  opensAt: number
  fighters: Fighter[]
  attack: number[] | null
}

export type BookListing = { game: "book"; code: string; players: number; playing: boolean }

export function spell(tiles: Tile[]) {
  return tiles.map(tile => tile.letter).join("")
}

export function scoreTiles(tiles: Tile[]) {
  return tiles.reduce((sum, tile) => sum + tileScores[tile.kind], 0)
}

export function standings(fighters: Fighter[]) {
  return fighters.toSorted((a, b) => b.health - a.health || b.plays.length - a.plays.length || b.damage - a.damage)
}
