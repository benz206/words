import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react"
import { flushSync } from "react-dom"
import { adjacent, wordProblem, type GameView } from "./game"

const preview = "PLAYRUZEBITZNGOS".split("")
const buzz = [8, 5, 6, 11]

export function Preview() {
  return <div className="preview" aria-hidden="true">
    <Board letters={preview} path={buzz}/>
    <svg className="cursor" viewBox="0 0 68 78" fill="white" stroke="var(--ink)" strokeWidth="4" strokeLinejoin="round">
      <path d="M6 7q-1-5 4-3l52 37q4 3-1 4l-22 2 10 19-12 7-11-20-14 15q-4 4-4-2Z"/>
    </svg>
    <svg className="burst" viewBox="0 0 64 67" fill="none" stroke="var(--ink)" strokeWidth="6" strokeLinecap="round">
      <path d="m9 28 7-23m9 35 24-22M37 56l22-6"/>
    </svg>
  </div>
}

type BoardProps = {
  letters: string[]
  path: number[]
  add?: (index: number) => void
  finish?: () => void
  reset?: () => void
  feedback?: "ready" | "accepted" | "rejected" | "repeat"
}

type Point = { x: number; y: number }

export function crossedTiles(from: Point, to: Point, size = 4, via: Point[] = []) {
  const tiles: number[] = []
  for (const sample of [...via, to]) {
    const dx = sample.x - from.x
    const dy = sample.y - from.y
    const steps = Math.ceil(Math.hypot(dx, dy) * 5)
    for (let i = 1; i <= steps; i++) {
      const x = from.x + dx * i / steps
      const y = from.y + dy * i / steps
      if (x < 0 || y < 0 || x >= size || y >= size) continue
      if (Math.hypot(x % 1 - 0.5, y % 1 - 0.5) >= 0.46) continue
      const index = Math.floor(y) * size + Math.floor(x)
      if (index !== tiles.at(-1)) tiles.push(index)
    }
    from = sample
  }
  return tiles
}

const settleMs = 80

type Joint = { cell: number; from: Point; since: number }
type Line = { joints: Joint[]; spurs: Joint[] }

export const emptyLine: Line = { joints: [], spurs: [] }

function center(cell: number, size: number): Point {
  return { x: cell % size + 0.5, y: Math.floor(cell / size) + 0.5 }
}

function nearest(point: Point, start: Point, end: Point): Point {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const along = ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy || 1)
  const amount = Math.min(1, Math.max(0, along))
  return { x: start.x + dx * amount, y: start.y + dy * amount }
}

function settle({ from, since }: Joint, to: Point, now: number): Point {
  const left = 1 - Math.min(1, (now - since) / settleMs)
  const amount = 1 - left * left
  return { x: from.x + (to.x - from.x) * amount, y: from.y + (to.y - from.y) * amount }
}

export function linePoints({ joints, spurs }: Line, size: number, now: number, tail?: Point): Point[] {
  const points = joints.map(joint => settle(joint, center(joint.cell, size), now))
  const last = points.at(-1)
  if (!last || !tail) return points
  return [...points, ...spurs.map(spur => settle(spur, nearest(spur.from, last, tail), now)), tail]
}

export function followPath(line: Line, path: number[], size: number, now: number, tail?: Point): Line {
  const points = linePoints(line, size, now)
  const split = line.joints.findIndex((joint, i) => joint.cell !== path[i])
  const kept = split === -1 ? line.joints.length : split
  const start = points.slice(0, kept).at(-1)
  const added = path.slice(kept).map(cell => {
    const to = center(cell, size)
    return { cell, from: start && tail ? nearest(to, start, tail) : to, since: now }
  })
  const dropped = line.joints.slice(kept).map(({ cell }, i) => ({ cell, from: points[kept + i], since: now }))
  return { joints: [...line.joints.slice(0, kept), ...added], spurs: added.length ? [] : dropped }
}

function svgPoints(points: Point[]) {
  return points.map(({ x, y }) => `${x * 100},${y * 100}`).join(" ")
}

function draw(strokes: SVGGElement | null, line: Line, size: number, tail?: Point) {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  const points = svgPoints(linePoints(line, size, still ? Infinity : performance.now(), tail))
  for (const stroke of strokes?.children ?? []) stroke.setAttribute("points", points)
}

export function Board({ letters, path, add, finish, reset, feedback }: BoardProps) {
  const size = Math.sqrt(letters.length)
  const pointer = useRef<{ id: number; rect: DOMRect; position: Point } | null>(null)
  const line = useRef(emptyLine)
  const strokes = useRef<SVGGElement>(null)
  useLayoutEffect(() => {
    const started = performance.now()
    line.current = followPath(line.current, path, size, started, pointer.current?.position)
    let frame: number
    function animate() {
      draw(strokes.current, line.current, size, pointer.current?.position)
      if (performance.now() - started < settleMs) frame = requestAnimationFrame(animate)
    }
    animate()
    return () => cancelAnimationFrame(frame)
  }, [path, size])
  function boardPoint(event: { clientX: number; clientY: number }, rect: DOMRect) {
    return { x: (event.clientX - rect.left) / rect.width * size, y: (event.clientY - rect.top) / rect.height * size }
  }
  function trace(event: PointerEvent<HTMLDivElement>) {
    const active = pointer.current
    if (active?.id !== event.pointerId) return
    const point = boardPoint(event, active.rect)
    const samples = event.nativeEvent.getCoalescedEvents?.() ?? []
    const via = samples.map(sample => boardPoint(sample, active.rect))
    const crossed = crossedTiles(active.position, point, size, via)
    active.position = point
    if (add && crossed.length) flushSync(() => {
      for (const index of crossed) add(index)
    })
    draw(strokes.current, line.current, size, point)
  }
  function cancel(event: PointerEvent<HTMLDivElement>) {
    if (pointer.current?.id !== event.pointerId) return
    pointer.current = null
    reset?.()
  }

  return <div className="board" data-size={size} data-feedback={feedback}>
    <div className="tiles"
      onPointerDown={event => {
        if (!add || pointer.current || event.button !== 0 || !event.isPrimary) return
        const rect = event.currentTarget.getBoundingClientRect()
        pointer.current = { id: event.pointerId, rect, position: boardPoint(event, rect) }
        line.current = emptyLine
        event.currentTarget.setPointerCapture(event.pointerId)
        reset?.()
        if (event.target instanceof Element) {
          const tile = event.target.closest<HTMLElement>("[data-tile]")
          if (tile) add(Number(tile.dataset.tile))
        }
      }}
      onPointerMove={trace}
      onPointerUp={event => {
        if (event.pointerId !== pointer.current?.id) return
        trace(event)
        pointer.current = null
        draw(strokes.current, line.current, size)
        finish?.()
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}>
      {letters.map((letter, i) => <div key={i} data-tile={i} className={path.includes(i) ? "tile selected" : "tile"}>
        <span>{letter}</span>
      </div>)}
      <svg viewBox={`0 0 ${size * 100} ${size * 100}`} aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {add ? <g ref={strokes}>
          <polyline stroke={feedback ? "none" : "#101014"} strokeWidth="18"/>
          <polyline stroke="var(--link)" strokeWidth="13"/>
        </g> : <polyline points={svgPoints(path.map(cell => center(cell, size)))} stroke="var(--link)" strokeWidth="20"/>}
      </svg>
    </div>
  </div>
}

export type Verdict = { feedback: "accepted" } | { feedback: "rejected"; reason: string }

export function useTrace({ board: letters, found, size }: GameView, dictionary: ReadonlySet<string> | undefined,
  submit: (path: number[]) => Promise<Verdict | void>, tick: (step: number) => void, miss: () => void, score: (length: number) => void) {
  const current = useRef<number[]>([])
  const [path, setPath] = useState<number[]>([])
  const [pending, setPending] = useState<string[]>([])
  const [verdict, setVerdict] = useState<Verdict & { word: string }>()
  const clearPath = useRef(0)
  const timeout = useRef(0)
  useEffect(() => () => {
    current.current = []
    window.clearTimeout(clearPath.current)
    window.clearTimeout(timeout.current)
  }, [])
  function reset() {
    window.clearTimeout(clearPath.current)
    window.clearTimeout(timeout.current)
    setVerdict(undefined)
    update([])
  }
  function update(next: number[]) {
    current.current = next
    setPath(next)
  }
  function add(index: number) {
    const route = current.current
    const last = route.at(-1)
    if (last !== undefined && !adjacent(last, index, size)) return
    if (index === route.at(-2)) update(route.slice(0, -1))
    else if (!route.includes(index)) update([...route, index])
    else return
    tick(current.current.length)
  }
  function spelling(route: number[]) {
    return route.map(index => letters[index]).join("")
  }
  function problem(word: string) {
    if (pending.includes(word)) return "Already submitted"
    return wordProblem(word, found, dictionary)
  }
  function show(result: Verdict) {
    window.clearTimeout(clearPath.current)
    window.clearTimeout(timeout.current)
    setVerdict({ ...result, word: spelling(current.current) })
    if (result.feedback === "rejected") miss()
    clearPath.current = window.setTimeout(() => setPath([]), result.feedback === "accepted" ? 120 : 180)
    timeout.current = window.setTimeout(() => setVerdict(undefined), result.feedback === "accepted" ? 440 : 380)
  }
  function reward(word: string) {
    score(word.length)
    navigator.vibrate?.(15)
  }
  async function finish() {
    const completed = current.current
    if (!completed.length) return
    const word = spelling(completed)
    if (completed.length === 1) return reset()
    const reason = problem(word)
    if (reason) return show({ feedback: "rejected", reason })
    setPending(entries => [...entries, word])
    if (dictionary) {
      show({ feedback: "accepted" })
      reward(word)
    } else setPath([])
    const result = await submit(completed)
    setPending(entries => entries.filter(entry => entry !== word))
    if (current.current !== completed) return
    if (!result) return reset()
    if (result.feedback === "accepted" && !dictionary) reward(word)
    if (!dictionary || result.feedback === "rejected") show(result)
  }
  const known = useMemo(() => pending.filter(word => dictionary?.has(word)), [pending, dictionary])
  const trace = verdict?.word ?? spelling(path)
  let feedback: BoardProps["feedback"] = verdict?.feedback
  if (!verdict && path.length) {
    if (found.includes(trace) || pending.includes(trace)) feedback = "repeat"
    else if (dictionary && !problem(trace)) feedback = "ready"
  }
  const rejection = verdict?.feedback === "rejected" ? verdict.reason : ""
  const earned = feedback === "ready" || feedback === "accepted"
  return { letters, path, add, finish, reset, trace, feedback: path.length ? feedback : undefined,
    rejection, pending: known, earned }
}
