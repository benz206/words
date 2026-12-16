"use client"

import { memo, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from "react"
import { Bot, Crown, Icon, Stuck, Wins } from "./art"
import { Board, useTrace, type Verdict } from "./board"
import { Confetti } from "./confetti"
import { previewScore, readiness, roundWinners, rulesets, scoreWord, type GameView, type RoomView } from "./game"
import "./round.css"

type RoundProps = {
  game: GameView
  dictionary?: ReadonlySet<string>
  act: (action: "submit" | "end" | "rematch", fields?: { path: number[] }) => Promise<Verdict | void>
  busy: boolean
  lobby: () => void
  ready: (ready: boolean) => void
  tick: (step: number) => void
  score: (length: number) => void
  miss: () => void
  buzz: () => void
  clock: (seconds: number) => void
  timeUp: () => void
  fanfare: () => void
  leave: () => void
}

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

function useLiveStings(game: GameView) {
  const { stings, serverNow } = game
  const skew = useRef(Infinity)
  const [cleared, setCleared] = useState(0)

  useEffect(() => {
    skew.current = Math.min(skew.current, Date.now() - serverNow)
    let timer: number
    function wait(now: number) {
      const next = Math.min(...stings.map(sting => sting.until).filter(until => until > now))
      if (next === Infinity) return
      timer = window.setTimeout(() => {
        setCleared(next)
        wait(next)
      }, next + skew.current - Date.now())
    }
    wait(serverNow)
    return () => window.clearTimeout(timer)
  }, [stings, serverNow])

  return useMemo(() => {
    const now = Math.max(cleared, game.serverNow)
    return { ...game, stings: game.stings.filter(sting => sting.until > now) }
  }, [game, cleared])
}

function Timer({ seconds }: { seconds: number }) {
  return <div className="round-timer" role="timer" aria-label="Time remaining" data-urgent={seconds <= 10}>
    <Icon name="time"/>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
  </div>
}

function Rankings({ game }: { game: GameView }) {
  const players = [...game.players].sort((left, right) => right.score - left.score)
  const winners = game.phase === "results" ? roundWinners(players) : []
  const stuck = game.stings.map(sting => sting.target)
  return <ol className="round-ranks">
    {players.map(player => <li key={player.id} data-you={player.id === game.youId}>
      <span className="round-place" data-winner={winners.includes(player)}>
        {players.findIndex(item => item.score === player.score) + 1}{stuck.includes(player.id) && <Stuck/>}
      </span>
      <span className="round-player" title={player.name}>
        {player.id === game.hostId && <Crown/>}
        {player.bot && <Bot level={player.bot}/>}
        <bdi className="truncate">{player.name}</bdi>
        {player.id === game.youId && <small>(you)</small>}
      </span>
      <Wins count={player.wins}/>
      <small>{player.wordCount} {player.wordCount === 1 ? "word" : "words"}</small>
      <strong>{player.score.toLocaleString("en-US")} <small>pts</small></strong>
    </li>)}
  </ol>
}

const RoundPanel = memo(function RoundPanel({ game, select, selected }: {
  game: GameView
  select?: (word: string) => void
  selected?: string
}) {
  const results = game.phase === "results"
  const multi = game.mode === "multi"
  const [view, setView] = useState<"words" | "ranks">(multi ? "ranks" : "words")
  const words = results ? game.solutions.map(solution => solution.word) : [...game.found].reverse()
  const title = results ? "All words" : "Your words"

  return <section className="round-panel">
    {multi ? <div className="round-tabs" aria-label="Round stats">
      <button type="button" aria-pressed={view === "ranks"} onClick={() => setView("ranks")}>Leaderboard</button>
      <button type="button" aria-pressed={view === "words"} onClick={() => setView("words")}>{title}</button>
    </div> : <header className="round-panel-title"><h2>{title}</h2><span>{words.length}</span></header>}
    {view === "ranks" && <Rankings game={game}/>}
    {view === "words" && words.length === 0 && <div className="round-empty">Trace a word to add it here.</div>}
    {view === "words" && words.length > 0 && <ul className="round-words">
      {words.map(word => <li key={word}>
        {results ? <button type="button" title={word} aria-pressed={selected === word} onClick={() => select?.(word)}>
          <span>{word}</span>{game.found.includes(word) && <Icon name="check"/>}
        </button> : <span title={word}>{word}</span>}
      </li>)}
    </ul>}
  </section>
})

const Score = memo(function Score({ game }: { game: GameView }) {
  const score = game.players.find(player => player.id === game.youId)?.score
  const count = game.found.length === 1 ? "1 word" : game.found.length + " words"
  return <div className="round-score">
    <span>{game.phase === "results" ? "Your score" : count}</span>
    <strong key={score}>{score?.toLocaleString("en-US") ?? "—"} <small>pts</small></strong>
    {game.phase === "results" && <p>You found {game.found.length} of {game.solutions.length} words</p>}
  </div>
})

function StingNote({ game }: { game: GameView }) {
  const hit = game.stings.find(sting => sting.target === game.youId)
  const sting = hit ?? game.stings.findLast(sting => sting.by === game.youId)
  const rival = game.players.find(player => player.id === (hit ? sting?.by : sting?.target))
  if (!rival) return null
  const name = <bdi className="truncate">{rival.name}</bdi>
  return <span className="sting-note" data-hit={Boolean(hit)}>
    <Icon name="bee"/><span>{hit ? <>{name} stung you!</> : <>You stung {name}!</>}</span>
  </span>
}

function Playing({ game: latest, dictionary, act, tick, score, miss, buzz, clock, timeUp }: Omit<RoundProps, "busy" | "lobby" | "ready" | "fanfare" | "leave">) {
  const game = useLiveStings(latest)
  const seconds = useSeconds(game)
  const roundSeconds = game.duration
  const previous = useRef(seconds)
  const alarm = useEffectEvent(() => {
    if (seconds === 0) timeUp()
    else if (seconds <= 10) clock(seconds)
  })
  useEffect(() => {
    if (seconds === previous.current) return
    previous.current = seconds
    alarm()
  }, [seconds])
  const countdown = Math.max(0, seconds - roundSeconds)
  const [intro] = useState(countdown > 0)
  const cue = useEffectEvent(() => tick(countdown === 0 ? 6 : 4 - countdown))
  useEffect(() => {
    if (intro && countdown <= 3) cue()
  }, [intro, countdown])
  const { pending, ...board } = useTrace(game, dictionary, path => act("submit", { path }), tick, miss, score)
  const display = useMemo(() => previewScore(game, pending), [game, pending])
  const { trace } = board
  const hitUntil = game.stings.find(sting => sting.target === game.youId)?.until
  const hit = useEffectEvent(() => buzz())
  useEffect(() => {
    if (hitUntil) hit()
  }, [hitUntil])
  const solo = game.mode === "solo"
  const earned = board.earned && trace
  let caption: ReactNode = display.found.length ? "" : "Drag across letters to make a word"
  if (game.stings.some(sting => sting.by === game.youId || sting.target === game.youId)) caption = <StingNote game={game}/>
  if (countdown && solo) caption = "Get ready to play"
  if (countdown && !solo) caption = `Room ${game.code} · ${game.activeCount} ${game.activeCount === 1 ? "player" : "players"}`
  if (!seconds) caption = "Time’s up!"
  return <section className="round-view">
    <header className="round-heading">
      <h1>{solo ? "Solo round" : `Round ${game.round}`}{game.rules !== "race" && <> <small>{rulesets[game.rules].name}</small></>}</h1>
      <Timer seconds={Math.min(seconds, roundSeconds)}/>
    </header>
    <div className="round-layout">
      <div className="round-board-column" data-intro={intro && seconds === roundSeconds} data-stung={board.stuck.length > 0}>
        <div className="round-trace" aria-live="polite" data-long={trace.length > 14}>
          {seconds > 0 && board.rejection && <span className="rejected">{trace} · {board.rejection}</span>}
          {seconds > 0 && earned && <span className="earned">{earned} (+{scoreWord(earned)})</span>}
          {seconds > 0 && trace && !board.rejection && !earned && <span className="spelling" data-repeat={board.feedback === "repeat"}>{trace}</span>}
          {(!seconds || !trace) && caption}
        </div>
        {countdown > 0 ? <div className="countdown" role="status">
          <Board letters={game.board.map(() => "")} path={[]}/>
          <strong key={countdown} data-ready={countdown > 3}>{countdown > 3 ? "Ready" : countdown}</strong>
        </div> : <Board {...board} add={seconds ? board.add : undefined}/>}
      </div>
      <div className="round-sidebar">
        <Score game={display}/>
        <RoundPanel game={display}/>
        {solo && <button type="button" className="btn round-end" disabled={countdown > 0 || !seconds} onClick={() => void act("end")}>End round</button>}
      </div>
    </div>
  </section>
}

function resultTitle(game: GameView) {
  if (game.mode === "solo") return "Round complete!"
  const winners = roundWinners(game.players)
  if (!winners.length) return `Round ${game.round} complete!`
  if (winners.length > 1) return `Round ${game.round} tied!`
  if (winners[0].id === game.youId) return `You won round ${game.round}!`
  return <><bdi className="truncate">{winners[0].name}</bdi> won round {game.round}!</>
}

export function ReadyButton({ game, ready, busy }: Pick<RoundProps, "ready" | "busy"> & { game: RoomView }) {
  const checked = game.roster.some(player => player.id === game.youId && player.ready)
  return <button type="button" className="btn ready" aria-pressed={checked} disabled={busy} onClick={() => ready(!checked)}>
    {checked && <Icon name="check"/>}Ready
  </button>
}

function Results({ game, act, leave, lobby, busy, ready }: Pick<RoundProps, "game" | "act" | "leave" | "lobby" | "busy" | "ready">) {
  const [word, select] = useState(game.solutions[0]?.word)
  const solution = game.solutions.find(item => item.word === word)
  const host = game.youId === game.hostId
  const multi = game.mode === "multi"
  const { ready: readyCount, needed } = readiness(game.roster)
  return <section className="round-view round-results">
    <header className="round-heading"><h1>{resultTitle(game)}</h1></header>
    <div className="round-layout">
      <div className="round-board-column">
        <Board letters={game.board} path={solution?.path ?? []}/>
        <div className="round-trace" aria-live="polite">{solution && <>{solution.word} <strong>{scoreWord(solution.word).toLocaleString("en-US")} pts</strong></>}</div>
      </div>
      <div className="round-sidebar">
        <Score game={game}/>
        <RoundPanel game={game} select={select} selected={word}/>
        {multi && <p className="next-settings" role="status">
          Next · {rulesets[game.rules].name} · {game.size}×{game.size} · {game.duration}s
          {needed > 0 && <> · {readyCount}/{needed} ready</>}
        </p>}
        <div className="round-actions">
          {host ? <button type="button" className="btn primary" disabled={busy} onClick={() => void act("rematch")}>
            <Icon name="play"/>{multi ? "Next round" : "Play again"}
          </button> : <ReadyButton game={game} busy={busy} ready={ready}/>}
          <button type="button" className="btn" onClick={multi ? lobby : leave}>{multi ? "Lobby" : "Home"}</button>
        </div>
      </div>
    </div>
  </section>
}

export function Round({ game, dictionary, act, tick, score, leave, lobby, busy, miss, buzz, clock, timeUp, fanfare, ready }: RoundProps) {
  const phase = useRef(game.phase)
  const [watched] = useState(game.phase !== "results")
  const finish = useEffectEvent(() => fanfare())
  useEffect(() => {
    if (phase.current !== "results" && game.phase === "results") finish()
    phase.current = game.phase
  }, [game.phase])
  if (game.phase === "results") {
    const won = roundWinners(game.players).some(player => player.id === game.youId)
    return <>
      <Results game={game} act={act} leave={leave} lobby={lobby} busy={busy} ready={ready}/>
      {watched && won && <Confetti/>}
    </>
  }
  return <Playing game={game} dictionary={dictionary} act={act} tick={tick} score={score} miss={miss} buzz={buzz} clock={clock} timeUp={timeUp}/>
}
