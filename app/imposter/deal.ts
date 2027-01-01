import { categories, entries, type Category, type Entry } from "./words"

export const minPlayers = 3

export type Round = Entry & {
  players: string[]
  imposters: number[]
  starter: number
  turn: number
  revealed: boolean
}

export type Saved = {
  names: string[]
  categories: Category[]
  imposters: number
  used: string[]
  round: Round | null
}

export const fresh: Saved = { names: ["", "", "", ""], categories, imposters: 1, used: [], round: null }

export function restore(text: string | null): Saved {
  if (!text) return fresh
  const saved: Saved = { ...fresh, ...JSON.parse(text) }
  const known = categories.filter(category => saved.categories.includes(category))
  return { ...saved, categories: known.length ? known : categories }
}

export function playerNames(names: string[]) {
  return names.map((name, index) => name.trim() || `Player ${index + 1}`)
}

export function repeatedName(names: string[]) {
  const seen = new Set<string>()
  return playerNames(names).find(name => {
    const key = name.toLowerCase()
    if (seen.has(key)) return true
    seen.add(key)
    return false
  })
}

// Imposters always stay outnumbered.
export function maxImposters(players: number) {
  return Math.max(1, Math.floor((players - 1) / 2))
}

export function deal(saved: Saved, random = Math.random): Saved {
  const pick = (count: number) => Math.floor(random() * count)
  const players = playerNames(saved.names)
  const pool = entries.filter(entry => saved.categories.includes(entry.category))
  let used = saved.used
  let unused = pool.filter(entry => !used.includes(entry.word))
  if (!unused.length) {
    const last = used.at(-1)
    used = used.filter(word => !pool.some(entry => entry.word === word))
    unused = pool.filter(entry => entry.word !== last)
  }
  const entry = unused[pick(unused.length)]
  const seats = players.map((_, seat) => seat)
  const count = Math.min(saved.imposters, maxImposters(players.length))
  const imposters = Array.from({ length: count }, () => seats.splice(pick(seats.length), 1)[0])
  return {
    ...saved,
    used: [...used, entry.word],
    // The starter is drawn from everyone, so going first never clears a player.
    round: { ...entry, players, imposters, starter: pick(players.length), turn: 0, revealed: false },
  }
}
