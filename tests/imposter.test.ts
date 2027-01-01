import assert from "node:assert/strict"
import { test } from "bun:test"
import { deal, fresh, maxImposters, playerNames, repeatedName, restore, type Saved } from "../app/imposter/deal"
import { categories, entries } from "../app/imposter/words"

const table: Saved = { ...fresh, names: ["Maya", "Leo", "", "Ana", "Sam"] }

function round(saved: Saved) {
  assert(saved.round)
  return saved.round
}

test("every word has its own hint", () => {
  assert.equal(entries.length, 500)
  for (const category of categories) assert.equal(entries.filter(entry => entry.category === category).length, 50, category)
  for (const key of ["word", "hint"] as const) {
    const values = entries.map(entry => entry[key]?.toLowerCase())
    assert.deepEqual(values.filter((value, index) => !value || values.indexOf(value) !== index), [], `repeated ${key}`)
  }
})

test("hints never give the word away", () => {
  const leaks = entries.filter(({ word, hint }) => {
    const parts = word.toLowerCase().split(/[\s-]/).filter(part => part.length > 2)
    return parts.some(part => hint.toLowerCase().includes(part))
  })
  assert.deepEqual(leaks, [])
})

test("a deal picks distinct imposters who stay outnumbered", () => {
  for (let players = 3; players <= 12; players++) {
    for (let run = 0; run < 50; run++) {
      const { imposters, starter } = round(deal({ ...fresh, names: Array(players).fill(""), imposters: 9 }))
      assert.equal(new Set(imposters).size, maxImposters(players))
      assert(imposters.every(seat => seat >= 0 && seat < players))
      assert(imposters.length < players - imposters.length)
      assert(starter >= 0 && starter < players)
    }
  }
})

test("anyone can be the imposter and anyone can start, including the imposter", () => {
  const rounds = Array.from({ length: 1000 }, () => round(deal(table)))
  assert.equal(new Set(rounds.map(({ imposters }) => imposters[0])).size, 5)
  assert.equal(new Set(rounds.map(({ starter }) => starter)).size, 5)
  assert(rounds.some(({ imposters, starter }) => imposters.includes(starter)))
})

test("words only repeat once the chosen categories run out", () => {
  let saved: Saved = { ...table, categories: ["Food"], used: ["Dog"] }
  const words: string[] = []
  for (let run = 0; run < 51; run++) {
    saved = deal(saved)
    assert.equal(round(saved).category, "Food")
    words.push(round(saved).word)
  }
  assert.equal(new Set(words.slice(0, 50)).size, 50)
  assert.notEqual(words[50], words[49])
  assert.deepEqual(saved.used, ["Dog", words[50]])
})

test("blank names get a seat number and repeats are caught", () => {
  assert.deepEqual(playerNames([" Maya ", "", "Leo"]), ["Maya", "Player 2", "Leo"])
  assert.equal(repeatedName(["Maya", "Leo", ""]), undefined)
  assert.equal(repeatedName(["Sam", "Leo", "sam "]), "sam")
  assert.equal(repeatedName(["Player 2", ""]), "Player 2")
})

test("a saved round survives a reload and drops unknown categories", () => {
  const saved = deal(table)
  assert.deepEqual(restore(JSON.stringify(saved)), saved)
  assert.deepEqual(restore(null), fresh)
  assert.deepEqual(restore(JSON.stringify({ ...saved, categories: ["Food", "Gone"] })).categories, ["Food"])
  assert.deepEqual(restore(JSON.stringify({ ...saved, categories: ["Gone"] })).categories, categories)
})
