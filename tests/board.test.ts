import assert from "node:assert/strict"
import { test } from "bun:test"
import { linePoints } from "../app/board"

const finger = { x: 1.2, y: 0.8 }

test("the swipe line only turns on letter centers while its end follows the finger", () => {
  assert.deepEqual(linePoints([0, 1, 6], 4, finger), [{ x: 0.5, y: 0.5 }, { x: 1.5, y: 0.5 }, { x: 2.5, y: 1.5 }, finger])
})

test("lifting the finger leaves the line on the traced letters only", () => {
  assert.deepEqual(linePoints([0, 1, 5], 4), [{ x: 0.5, y: 0.5 }, { x: 1.5, y: 0.5 }, { x: 1.5, y: 1.5 }])
})

test("no line is drawn until the finger reaches a letter", () => {
  assert.deepEqual(linePoints([], 4, finger), [])
})
