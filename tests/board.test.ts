import assert from "node:assert/strict"
import { test } from "bun:test"
import { emptyLine, followPath, linePoints } from "../app/board"

type Points = ReturnType<typeof linePoints>

const finger = { x: 1.2, y: 0.8 }
const first = followPath(emptyLine, [0], 4, 0, { x: 0.5, y: 0.5 })

function assertStraight(points: Points) {
  const [start] = points
  const end = points[points.length - 1]
  for (const { x, y } of points) {
    const offset = (x - start.x) * (end.y - start.y) - (y - start.y) * (end.x - start.x)
    assert(Math.abs(offset) < 1e-9, `${x},${y} is off the line`)
  }
}

test("a new letter bends the swipe line gradually while its end stays on the finger", () => {
  const line = followPath(first, [0, 1], 4, 100, finger)
  const joined = linePoints(line, 4, 100, finger)
  assertStraight(joined)
  assert.deepEqual(joined.at(-1), finger)
  const moved = { x: 1.4, y: 0.9 }
  assert.deepEqual(linePoints(line, 4, 120, moved).at(-1), moved)
  assert.deepEqual(linePoints(line, 4, 1000, moved), [{ x: 0.5, y: 0.5 }, { x: 1.5, y: 0.5 }, moved])
})

test("backtracking pulls the swipe line off the dropped letter and back to the finger", () => {
  const line = followPath(first, [0, 1], 4, 100, finger)
  const back = { x: 0.8, y: 0.6 }
  const dropped = followPath(line, [0], 4, 1000, back)
  assert.deepEqual(linePoints(dropped, 4, 1000, back), [{ x: 0.5, y: 0.5 }, { x: 1.5, y: 0.5 }, back])
  const settled = linePoints(dropped, 4, 2000, back)
  assertStraight(settled)
  assert.deepEqual(settled.at(-1), back)
})

test("lifting the finger leaves the line on the traced letters only", () => {
  const line = followPath(first, [0, 1, 5], 4, 100, finger)
  assert.deepEqual(linePoints(line, 4, 1000), [{ x: 0.5, y: 0.5 }, { x: 1.5, y: 0.5 }, { x: 1.5, y: 1.5 }])
})
