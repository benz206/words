import { useEffect, useRef, useState, type PointerEvent } from "react"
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
  feedback?: "ready" | "accepted" | "rejected"
}

type Point = { x: number; y: number }

export function crossedTiles(from: Point, to: Point, size = 4) {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) * 5))
  const tiles: number[] = []
  for (let i = 1; i <= steps; i++) {
    const x = from.x + dx * i / steps
    const y = from.y + dy * i / steps
    if (x < 0 || y < 0 || x >= size || y >= size) continue
    if (Math.hypot(x % 1 - 0.5, y % 1 - 0.5) >= 0.46) continue
    const index = Math.floor(y) * size + Math.floor(x)
    if (index !== tiles.at(-1)) tiles.push(index)
  }
  return tiles
}

export function Board({ letters, path, add, finish, reset, feedback }: BoardProps) {
  const size = Math.sqrt(letters.length)
  const pointer = useRef<number | null>(null)
  const previous = useRef<Point | null>(null)
  function trace(event: PointerEvent<HTMLDivElement>) {
    if (pointer.current !== event.pointerId) return
    const rect = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width * size
    const y = (event.clientY - rect.top) / rect.height * size
    const point = { x, y }
    for (const index of crossedTiles(previous.current ?? point, point, size)) add?.(index)
    previous.current = point
  }

  const segments = path.slice(1).map((to, i) => {
    const from = path[i]
    return <line key={from + "-" + to} pathLength="1"
      x1={from % size * 100 + 50} y1={Math.floor(from / size) * 100 + 50}
      x2={to % size * 100 + 50} y2={Math.floor(to / size) * 100 + 50}
      style={{ animationDelay: add ? "0ms" : i * 36 + "ms" }}/>
  })

  return <div className="board" data-size={size} data-feedback={feedback}>
    <div className="tiles"
      onPointerDown={event => {
        if (!add || event.button !== 0 || !event.isPrimary) return
        event.currentTarget.setPointerCapture(event.pointerId)
        pointer.current = event.pointerId
        previous.current = null
        reset?.()
        trace(event)
      }}
      onPointerMove={trace}
      onPointerUp={event => {
        if (event.pointerId !== pointer.current) return
        trace(event)
        pointer.current = null
        finish?.()
      }}
      onLostPointerCapture={() => {
        if (pointer.current !== null) reset?.()
        pointer.current = null
      }}>
      {letters.map((letter, i) => <div key={i} className={path.includes(i) ? "tile selected" : "tile"}>
        <span>{letter}</span>
      </div>)}
      <svg viewBox={`0 0 ${size * 100} ${size * 100}`} aria-hidden="true" strokeLinecap="round">
        {add && <g stroke="#101014" strokeWidth="23">{segments}</g>}
        <g stroke="var(--link)" strokeWidth={add ? 16 : 20}>{segments}</g>
      </svg>
    </div>
  </div>
}

export type Verdict = { feedback: "accepted" } | { feedback: "rejected"; reason: string }

export function useTrace({ board: letters, found, size }: GameView, dictionary: ReadonlySet<string> | undefined,
  submit: (path: number[]) => Promise<Verdict | void>, tick: (step: number) => void, miss: () => void) {
  const current = useRef<number[]>([])
  const [path, setPath] = useState<number[]>([])
  const [pending, setPending] = useState<{ word: string; path: number[] }[]>([])
  const [verdict, setVerdict] = useState<Verdict>()
  const timeout = useRef(0)
  useEffect(() => () => {
    current.current = []
    window.clearTimeout(timeout.current)
  }, [])
  function reset() {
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
  function problem(word: string, route: number[]) {
    if (pending.some(entry => entry.word === word && entry.path !== route)) return "Already submitted"
    return wordProblem(word, found, dictionary)
  }
  async function finish() {
    const completed = current.current
    if (!completed.length) return
    const word = spelling(completed)
    const reason = problem(word, completed)
    let result: Verdict | void
    if (reason) {
      result = { feedback: "rejected", reason }
    } else {
      setPending(entries => [...entries, { word, path: completed }])
      result = await submit(completed)
      setPending(entries => entries.filter(entry => entry.path !== completed))
    }
    if (current.current !== completed) return
    if (!result) return reset()
    const rejected = result.feedback === "rejected"
    if (rejected) miss()
    setVerdict(result)
    timeout.current = window.setTimeout(reset, rejected ? 650 : 320)
  }
  const trace = spelling(path)
  const ready = dictionary && !problem(trace, path)
  const feedback: BoardProps["feedback"] = verdict?.feedback ?? (ready ? "ready" : undefined)
  const rejection = verdict?.feedback === "rejected" ? verdict.reason : ""
  return { letters, path, add, finish, reset, trace, feedback, rejection }
}
