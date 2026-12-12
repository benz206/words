"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"
import { Crown, Icon } from "./art"
import { Board, useTrace, type Verdict } from "./board"
import { roundDurationMs, scoreWord, type GameView } from "./game"
import "./round.css"

type RoundProps = {
  game: GameView
  act: (action: "submit" | "end" | "rematch", fields?: { path: number[] }) => Promise<Verdict | void>
  busy: boolean
  lobby: () => void
  tick: (step: number) => void
  score: (length: number) => void
  miss: () => void
  leave: () => void
}

const roundSeconds = roundDurationMs / 1000
const coveredTiles = Array<string>(16).fill("")

function useSeconds(game: GameView) {
  const duration = Math.max(0, (game.endsAt ?? game.serverNow) - game.serverNow)
  const deadline = useRef(Infinity)
  const [seconds, setSeconds] = useState(Math.ceil(duration / 1000))

  useEffect(() => {
    deadline.current = Math.min(deadline.current, Date.now() + duration)
    let timer: number
    function refresh() {
      const left = Math.max(0, deadline.current - Date.now())
      setSeconds(Math.ceil(left / 1000))
      window.clearTimeout(timer)
      if (left > 0) timer = window.setTimeout(refresh, left % 1000 || 1000)
    }
    timer = window.setTimeout(refresh, 0)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [duration])

  return seconds
}

function Timer({ seconds }: { seconds: number }) {
  return <div className="round-timer" role="timer" aria-label="Time remaining" data-urgent={seconds <= 10}>
    <Icon name="time"/>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
  </div>
}

function Pager({ page, pages, change }: { page: number; pages: number; change: (next: number) => void }) {
  if (pages < 2) return null
  return <div className="round-pager">
    <button type="button" aria-label="Previous page" disabled={page === 0} onClick={() => change(page - 1)}><Icon name="left"/></button>
    <span>{page + 1} / {pages}</span>
    <button type="button" aria-label="Next page" disabled={page + 1 >= pages} onClick={() => change(page + 1)}><Icon name="right"/></button>
  </div>
}

function Rankings({ game }: { game: GameView }) {
  const [page, setPage] = useState(0)
  const players = [...game.players].sort((left, right) => right.score - left.score)
  const pages = Math.ceil(players.length / 3)
  const current = Math.min(page, Math.max(0, pages - 1))
  return <>
    <ol className="round-ranks">
      {players.slice(current * 3, current * 3 + 3).map(player => <li key={player.id}>
        <span className="round-place">{players.findIndex(item => item.score === player.score) + 1}</span>
        <span className="round-player" title={player.name}>
          {player.id === game.hostId && <Crown/>}
          <bdi className="truncate">{player.name}</bdi>
          {player.id === game.youId && <small>(you)</small>}
        </span>
        <small>{player.wordCount} {player.wordCount === 1 ? "word" : "words"}</small>
        <strong>{player.score.toLocaleString("en-US")} <small>pts</small></strong>
      </li>)}
    </ol>
    <Pager page={current} pages={pages} change={setPage}/>
  </>
}

function RoundPanel({ game, select, selected }: {
  game: GameView
  select?: (word: string) => void
  selected?: string
}) {
  const results = game.phase === "results"
  const multi = game.mode === "multi"
  const [view, setView] = useState<"words" | "ranks">(multi ? "ranks" : "words")
  const [page, setPage] = useState(0)
  const words = results ? game.solutions.map(solution => solution.word) : [...game.found].reverse()
  const visible = words.slice(page * 6, page * 6 + 6)
  const pages = Math.ceil(words.length / 6)
  const title = results ? "All words" : "Your words"

  function change(next: number) {
    setPage(next)
    const first = words[next * 6]
    if (first) select?.(first)
  }

  return <section className="round-panel">
    {multi ? <div className="round-tabs" aria-label="Round stats">
      <button type="button" aria-pressed={view === "ranks"} onClick={() => setView("ranks")}>Leaderboard</button>
      <button type="button" aria-pressed={view === "words"} onClick={() => setView("words")}>{title}</button>
    </div> : <header className="round-panel-title"><h2>{title}</h2><span>{words.length}</span></header>}
    {view === "ranks" ? <Rankings game={game}/> : <>
      {visible.length > 0 ? <ul className="round-words">
        {visible.map(word => <li key={word}>
          {results ? <button type="button" title={word} aria-pressed={selected === word} onClick={() => select?.(word)}>
            <span>{word}</span>{game.found.includes(word) && <Icon name="check"/>}
          </button> : <span title={word}>{word}</span>}
        </li>)}
      </ul> : <div className="round-empty">Trace a word to add it here.</div>}
      <Pager page={page} pages={pages} change={change}/>
    </>}
  </section>
}

function Score({ game }: { game: GameView }) {
  const score = game.players.find(player => player.id === game.youId)?.score
  const count = game.found.length === 1 ? "1 word" : game.found.length + " words"
  return <div className="round-score">
    <span>{game.phase === "results" ? "Your score" : count}</span>
    <strong key={score}>{score?.toLocaleString("en-US") ?? "—"} <small>pts</small></strong>
    {game.phase === "results" && <p>You found {game.found.length} of {game.solutions.length} words</p>}
  </div>
}

function Playing({ game, act, tick, score, miss }: Pick<RoundProps, "game" | "act" | "tick" | "score" | "miss">) {
  const seconds = useSeconds(game)
  const countdown = Math.max(0, seconds - roundSeconds)
  const [intro] = useState(countdown > 0)
  const cue = useEffectEvent(() => tick(countdown === 0 ? 6 : 4 - countdown))
  useEffect(() => {
    if (intro && countdown <= 3) cue()
  }, [intro, countdown])
  const board = useTrace(game.board, path => act("submit", { path }), tick, miss)
  const trace = board.path.map(index => game.board[index]).join("")
  const [seen, setSeen] = useState(game.found.length)
  const latest = game.found.length > seen ? game.found.at(-1) : undefined
  const confirmed = useRef(game.found.length)
  useEffect(() => {
    if (latest && game.found.length > confirmed.current) score(latest.length)
    confirmed.current = game.found.length
  }, [game.found.length, latest, score])
  const solo = game.mode === "solo"
  const earned = trace ? board.feedback === "accepted" && trace : latest
  let caption = trace || "Drag across letters to make a word"
  if (countdown && solo) caption = "Get ready to play"
  if (countdown && !solo) caption = `Room ${game.code} · ${game.activeCount} ${game.activeCount === 1 ? "player" : "players"}`
  if (!seconds) caption = "Time’s up!"
  return <section className="round-view">
    <header className="round-heading">
      <h1>{solo ? "Solo round" : `Round ${game.round}`}</h1>
      <Timer seconds={Math.min(seconds, roundSeconds)}/>
    </header>
    <div className="round-layout">
      <div className="round-board-column" data-intro={intro && seconds === roundSeconds}>
        {countdown > 0 ? <div className="countdown" role="status">
          <Board letters={coveredTiles} path={[]}/>
          <strong key={countdown} data-ready={countdown > 3}>{countdown > 3 ? "Ready" : countdown}</strong>
        </div> : <Board {...board} add={seconds ? board.add : undefined} reset={() => {
            setSeen(game.found.length)
            board.reset()
          }}/>}
        <div className="round-trace" aria-live="polite">
          {seconds > 0 && board.rejection && <span className="rejected">{trace} · {board.rejection}</span>}
          {seconds > 0 && earned && <span key={earned} className="earned">{earned} <strong>+{scoreWord(earned).toLocaleString("en-US")}</strong></span>}
          {(!seconds || (!board.rejection && !earned)) && caption}
        </div>
      </div>
      <div className="round-sidebar">
        <Score game={game}/>
        <RoundPanel game={game}/>
        {solo && <button type="button" className="btn round-end" disabled={countdown > 0 || !seconds} onClick={() => void act("end")}>End round</button>}
      </div>
    </div>
  </section>
}

function Results({ game, act, leave, lobby, busy }: Pick<RoundProps, "game" | "act" | "leave" | "lobby" | "busy">) {
  const [word, select] = useState(game.solutions[0]?.word)
  const solution = game.solutions.find(item => item.word === word)
  const host = game.youId === game.hostId
  const multi = game.mode === "multi"
  return <section className="round-view round-results">
    <header className="round-heading"><h1>{multi ? `Round ${game.round} complete!` : "Round complete!"}</h1></header>
    <div className="round-layout">
      <div className="round-board-column">
        <Board letters={game.board} path={solution?.path ?? []}/>
        <div className="round-trace" aria-live="polite">{solution && <>{solution.word} <strong>{scoreWord(solution.word).toLocaleString("en-US")} pts</strong></>}</div>
      </div>
      <div className="round-sidebar">
        <Score game={game}/>
        <RoundPanel game={game} select={select} selected={word}/>
        <div className="round-actions">
          {host ? <button type="button" className="btn primary" disabled={busy} onClick={() => void act("rematch")}>
            <Icon name="play"/>{multi ? "Next round" : "Play again"}
          </button> : <span role="status">Waiting for the leader…</span>}
          <button type="button" className="btn" onClick={multi ? lobby : leave}>{multi ? "Lobby" : "Home"}</button>
        </div>
      </div>
    </div>
  </section>
}

export function Round({ game, act, tick, score, leave, lobby, busy, miss }: RoundProps) {
  if (game.phase === "results") return <Results game={game} act={act} leave={leave} lobby={lobby} busy={busy}/>
  return <Playing game={game} act={act} tick={tick} score={score} miss={miss}/>
}
