"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"
import { Icon, Wins } from "./art"
import type { Verdict } from "./board"
import { Confetti } from "./confetti"
import { ReadyButton } from "./round"
import { Face, History, Played, tileName, Word } from "./tiles"
import { countStepMs, damageCounted, scoreTiles, spell, standings, startingHealth, type BookView, type Fighter, type Play } from "./wordbook"
import "./book.css"

type BookProps = {
  game: BookView
  dictionary?: ReadonlySet<string>
  act: (action: "submit" | "pass" | "draft" | "end" | "rematch", fields?: { path?: number[]; turn: number }) => Promise<Verdict | void>
  busy: boolean
  online: boolean
  lobby: () => void
  ready: (ready: boolean) => void
  tick: (step: number) => void
  score: (length: number) => void
  miss: () => void
  clock: (seconds: number) => void
  timeUp: () => void
  fanfare: () => void
  leave: () => void
}

type Stage = "countdown" | "picking" | "locked" | "missed" | "reveal" | "spectating" | "summary"
type Result = ReturnType<typeof lastTurn>

const names = new Intl.ListFormat("en")

function lastTurn(fighters: Fighter[]) {
  const turns = Math.max(0, ...fighters.map(fighter => fighter.plays.length))
  const played = fighters.filter(fighter => fighter.plays.length === turns)
  const best = Math.max(0, ...played.map(lastScore))
  return { turns, played, best }
}

function lastScore(fighter: Fighter) {
  return fighter.plays.at(-1)?.score ?? 0
}

function isWord(word: string, dictionary?: ReadonlySet<string>) {
  return word.length >= 3 && (!dictionary || dictionary.has(word))
}

function pointsLabel(points: number) {
  return `${points} ${points === 1 ? "point" : "points"}`
}

function stageOf(game: BookView, me: Fighter | undefined, turns: number, opening: number, closing: number, sending: boolean, ready: boolean): Stage {
  if (game.phase === "results" && !opening) return "summary"
  if (!me || (me.health <= 0 && (!opening || me.plays.length < turns))) return "spectating"
  if (opening) return turns ? "reveal" : "countdown"
  if (sending || game.attack) return "locked"
  if (game.endsAt !== null && !closing) return ready ? "locked" : "missed"
  return "picking"
}

function useSteps(until: number | null, serverNow: number, step = 1000) {
  const skew = useRef(Infinity)
  const left = until === null ? 0 : Math.max(0, until - serverNow)
  const [clock, setClock] = useState({ until, steps: Math.ceil(left / step) })

  useEffect(() => {
    skew.current = Math.min(skew.current, Date.now() - serverNow)
    let timer: number
    function refresh() {
      const remaining = until === null ? 0 : Math.max(0, until + skew.current - Date.now())
      setClock({ until, steps: Math.ceil(remaining / step) })
      window.clearTimeout(timer)
      if (remaining > 0) timer = window.setTimeout(refresh, remaining % step || step)
    }
    timer = window.setTimeout(refresh, 0)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [until, serverNow, step])

  return clock.until === until ? clock.steps : Math.ceil(left / step)
}

function useFirstAttackers({ endsAt, fighters }: BookView) {
  const locked = fighters.filter(fighter => fighter.locked)
  const ids = locked.map(fighter => fighter.id).join()
  const [seen, setSeen] = useState({ endsAt, ids, first: endsAt === null ? [] : locked.map(fighter => fighter.id) })
  if (seen.endsAt !== endsAt || seen.ids !== ids) {
    const started = endsAt !== null && seen.endsAt !== endsAt
    const fresh = locked.filter(fighter => !seen.ids.includes(fighter.id)).map(fighter => fighter.id)
    const kept = endsAt === null ? [] : seen.first
    setSeen({ endsAt, ids, first: started ? fresh : kept })
  }
  return fighters.filter(fighter => seen.first.includes(fighter.id))
}

function Plate({ fighter, ticks }: { fighter: Fighter; ticks: number | null }) {
  const hit = ticks === null ? 0 : damageCounted(lastScore(fighter), fighter.lost, ticks)
  const health = ticks === null ? fighter.health : fighter.health + fighter.lost - hit
  return <div className="book-plate">
    <span className="book-name" title={fighter.name}><bdi className="truncate">{fighter.name}</bdi></span>
    {fighter.locked && <span className="book-lock" role="img" aria-label="Locked in" title="Locked in"><Icon name="lock"/></span>}
    {hit > 0 && <b key={hit} className="book-hit" aria-label={`Took ${hit} damage`}>−{hit}</b>}
    <span className="book-life"><Icon name="heart"/>{health}</span>
    <span className="book-health" role="meter" aria-label={`Health of ${fighter.name}`} aria-valuemin={0} aria-valuemax={startingHealth}
      aria-valuenow={health} data-low={health <= 5}>
      <i style={{ scale: `${health / startingHealth} 1` }}/>
    </span>
  </div>
}

function Spelling({ fighter, ticks, dictionary }: { fighter: Fighter; ticks: number | null; dictionary?: ReadonlySet<string> }) {
  const tiles = (fighter.spelling ?? []).map(cell => fighter.board[cell])
  const last = ticks === null ? undefined : fighter.plays.at(-1)
  return <div className="book-spelling" data-ready={isWord(spell(tiles), dictionary)}>
    {last !== undefined && <Played play={last} ticks={ticks}/>}
    {tiles.length > 0 && <Played play={{ tiles, score: scoreTiles(tiles) }}/>}
    {fighter.locked && !tiles.length && <span className="book-miss">Passed</span>}
  </div>
}

type RivalsProps = {
  fighters: Fighter[]
  result: Result
  ticks: number | null
  hidden: boolean
  spectating: boolean
  dictionary?: ReadonlySet<string>
}

function Rival({ fighter, result, ticks, hidden, spectating, dictionary }: Omit<RivalsProps, "fighters"> & { fighter: Fighter }) {
  const counting = ticks !== null
  const played = result.played.includes(fighter)
  const out = fighter.health <= 0 && !(counting && played)
  const empty = counting ? fighter.spent : fighter.spelling ?? []
  const letters = hidden ? "hidden" : fighter.board.filter((_, cell) => !empty.includes(cell)).map(tile => tile.letter).join(" ")
  return <li className="book-rival" data-out={out} data-best={!counting && played && result.best > 0 && lastScore(fighter) === result.best}>
    <div className="book-seat">
      <Plate fighter={fighter} ticks={ticks}/>
      {spectating ? <Spelling fighter={fighter} ticks={ticks} dictionary={dictionary}/> : <div className="book-said">
        {out && <span className="book-miss">Out · turn {fighter.plays.length}</span>}
        {!out && fighter.plays.length > 0 && <Played key={fighter.plays.length} play={fighter.plays[fighter.plays.length - 1]} ticks={ticks}/>}
      </div>}
      <div className="book-mini">
        <div role="img" aria-label={`Letters of ${fighter.name}: ${letters}`}>
          {fighter.board.map((tile, cell) => empty.includes(cell)
            ? <span key={tile.id} className="book-socket"/>
            : <Face key={tile.id} tile={tile} hidden={hidden}/>)}
        </div>
      </div>
      {spectating && <History plays={counting ? fighter.plays.slice(0, -1) : fighter.plays}/>}
    </div>
  </li>
}

function Rivals({ fighters, ...props }: RivalsProps) {
  const columns = fighters.length > 4 ? Math.ceil(fighters.length / 2) : fighters.length
  return <ul className="book-rivals" aria-label={props.spectating ? "Players still in" : "Rivals"} data-rows={fighters.length > 4 ? 2 : 1}
    style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
    {fighters.map(fighter => <Rival key={fighter.id} fighter={fighter} {...props}/>)}
  </ul>
}

const cellSize = 21.25
const cellPitch = 23.25

function cellPlace(cell: number) {
  return { translate: `${4.5 + (cell % 4) * cellPitch}cqi ${24.5 + Math.floor(cell / 4) * cellPitch}cqi` }
}

function trayPlace(order: number, count: number) {
  const size = Math.min(15, 96 / count)
  return { translate: `${50 + (order - count / 2) * size}cqi ${9.5 - size / 2}cqi`, scale: size / cellSize }
}

function Field({ me, path, open, hidden, ready, last, ticks, toggle, opening }: {
  me: Fighter
  path: number[]
  open: boolean
  hidden: boolean
  ready: boolean
  last?: Play | null
  ticks: number | null
  toggle: (cell: number) => void
  opening: number
}) {
  return <div className="book-field" data-ready={ready}>
    <div className="book-tray">{last && <Word tiles={last.tiles} ticks={ticks}/>}</div>
    <div className="book-board"/>
    {me.board.map((tile, cell) => <span key={cell} className="book-cell book-socket" style={cellPlace(cell)}/>)}
    {me.board.map((tile, cell) => {
      if (ticks !== null && me.spent.includes(cell)) return null
      const order = path.indexOf(cell)
      const picked = order >= 0
      return <button key={tile.id} type="button" className="book-cell" style={picked ? trayPlace(order, path.length) : cellPlace(cell)}
        aria-label={hidden ? "Hidden letter" : tileName(tile)} aria-pressed={picked} disabled={!open}
        data-first={order === 0} data-last={picked && order === path.length - 1} onClick={() => toggle(cell)}>
        <Face tile={tile} hidden={hidden}/>
      </button>
    })}
    {hidden && <div className="countdown book-start"><strong key={opening} data-ready={opening > 3}>{opening > 3 ? "Ready" : opening}</strong></div>}
  </div>
}

function Caption({ stage, word, points, ready, problem, last }: {
  stage: Stage
  word: string
  points: number
  ready: boolean
  problem: string
  last?: Play | null
}) {
  const scored = pointsLabel(points)
  let text = "Tap letters to spell"
  let tone = "hint"
  if (word) {
    text = word.length < 3 ? `${scored} · 3+ letters` : `${scored} · not a word`
    tone = "draft"
  }
  if (ready) {
    text = scored
    tone = "ready"
  }
  if (problem) {
    text = problem
    tone = "problem"
  }
  if (stage === "locked") {
    text = word ? `${scored} locked in` : "Passed"
    tone = word ? "ready" : "hint"
  }
  if (stage === "missed") {
    text = "No attack this turn"
    tone = "problem"
  }
  if (stage === "countdown") {
    text = "Get ready"
    tone = "hint"
  }
  if (stage === "reveal") {
    text = last ? scored : "No word"
    tone = last ? "ready" : "problem"
  }
  return <p className="book-caption" aria-live={stage === "reveal" ? "off" : "polite"} data-tone={tone}>
    <span className="sr-only">{word} </span><span key={text} className="book-caption-text">{text}</span>
  </p>
}

type Notice = { tone: "calm" | "urgent" | "good" | "bad"; title: string; note: string }

function turnResult(me: Fighter | undefined, result: Result): Notice {
  const top = result.played.filter(fighter => lastScore(fighter) === result.best)
  const word = spell(top[0]?.plays.at(-1)?.tiles ?? [])
  const lost = me?.lost ?? 0
  if (!result.best && !word) return { tone: "calm", title: "No words that turn", note: "Nobody took damage" }
  if (top.length === result.played.length) return { tone: "calm", title: "Dead even!", note: "Nobody took damage" }
  if (me && top.includes(me)) return { tone: "good", title: "You hit hardest!", note: `${spell(me.plays.at(-1)?.tiles ?? [])} for ${result.best}` }
  return {
    tone: lost ? "bad" : "calm",
    title: `${names.format(top.map(fighter => fighter.name))} hit hardest`,
    note: `${word} for ${result.best}${lost ? ` · you took ${lost}` : ""}`,
  }
}

function clockNotice(game: BookView, me: Fighter | undefined, first: Fighter[], picking: boolean): Notice {
  const waiting = game.fighters.filter(fighter => fighter.health > 0 && !fighter.locked && fighter !== me)
  const others = waiting.length ? `Waiting for ${names.format(waiting.map(fighter => fighter.name))}` : "Adding up the damage…"
  let title = "The clock is running!"
  if (first.length) title = `${names.format(first.map(fighter => fighter.name))} attacked first!`
  if (me && first.includes(me)) title = "You attacked first!"
  return picking ? { tone: "urgent", title, note: "Attack before time runs out" } : { tone: "calm", title, note: others }
}

function spectatorNote(game: BookView, me: Fighter | undefined, result: Result, first: Fighter[], counting: boolean) {
  if (game.endsAt !== null) return clockNotice(game, me, first, false).title
  if (counting && result.best) return "Counting points"
  return result.turns ? turnResult(me, result).title : "No clock until someone attacks"
}

function describe(stage: Stage, game: BookView, me: Fighter | undefined, result: Result, first: Fighter[], counting: boolean): Notice {
  const locked = game.fighters.filter(fighter => fighter.locked && fighter !== me)
  const ticking = game.endsAt !== null
  if (game.mode === "solo") {
    const last = me?.plays.at(-1)
    if (!result.turns) return { tone: "calm", title: "Spell your best word", note: "Any letters, any order" }
    if (!last) return { tone: "calm", title: "Fresh letters", note: "That turn scored 0" }
    return { tone: "good", title: `${spell(last.tiles)} scored ${last.score}`, note: "Spent letters were replaced" }
  }
  switch (stage) {
    case "countdown":
      return { tone: "calm", title: "Same letters for everyone", note: "Last one standing wins" }
    case "reveal":
      if (!result.best) return turnResult(me, result)
      return { tone: "calm", title: "Counting points", note: "Run out first and you take damage" }
    case "missed":
      return { tone: "bad", title: "Time’s up!", note: "Your board will be replaced" }
    case "spectating": {
      const title = me ? `You’re out! You fell on turn ${me.plays.length}` : "You’re watching"
      return { tone: "calm", title, note: spectatorNote(game, me, result, first, counting) }
    }
    case "locked":
      if (ticking) return clockNotice(game, me, first, false)
      return { tone: "calm", title: "You’re locked in", note: "No clock until someone attacks" }
    default: {
      if (ticking) return clockNotice(game, me, first, true)
      const notice: Notice = result.turns
        ? turnResult(me, result)
        : { tone: "calm", title: "Spell your best word", note: "No clock until someone attacks" }
      if (locked.length) return { ...notice, note: `${names.format(locked.map(fighter => fighter.name))} passed` }
      return notice
    }
  }
}

function Banner({ notice, seconds }: { notice: Notice; seconds: number }) {
  return <div className="book-banner" data-tone={notice.tone} data-ticking={seconds > 0}>
    {seconds > 0 && <span className="book-clock" role="timer" aria-label="Seconds left"><strong key={seconds}>{seconds}</strong></span>}
    <p role="status"><strong>{notice.title}</strong> <span>{notice.note}</span></p>
  </div>
}

function Totals({ plays }: { plays: (Play | null)[] }) {
  const total = plays.reduce((sum, play) => sum + (play?.score ?? 0), 0)
  const average = plays.length ? total / plays.length : 0
  return <dl className="round-score book-totals">
    <div><dt>Total</dt><dd>{total.toLocaleString("en-US")}</dd></div>
    <div><dt>Average per turn</dt><dd>{average.toFixed(1)}</dd></div>
  </dl>
}

function AttackLabel({ stage, solo }: { stage: Stage; solo: boolean }) {
  if (solo) return <><Icon name="bolt"/>Submit</>
  if (stage === "locked") return <><Icon name="lock"/>Locked in</>
  if (stage === "missed") return <><Icon name="time"/>Time’s up</>
  if (stage === "countdown") return <><Icon name="time"/>Get ready</>
  if (stage === "reveal") return <><Icon name="time"/>Counting</>
  return <><Icon name="bolt"/>Attack</>
}

type Draft = { turn: number; path: number[]; sending: boolean; problem: string }

function emptyDraft(turn: number): Draft {
  return { turn, path: [], sending: false, problem: "" }
}

export function Book({ game, dictionary, act, busy, online, lobby, ready: setReady, tick, score, miss, clock, timeUp, fanfare, leave }: BookProps) {
  const me = game.fighters.find(fighter => fighter.id === game.youId)
  const [saved, setDraft] = useState(() => ({ ...emptyDraft(game.turn), path: me?.spelling ?? [] }))
  const draft = saved.turn === game.turn ? saved : emptyDraft(game.turn)
  const result = lastTurn(game.fighters)
  const opening = useSteps(game.opensAt, game.serverNow, result.turns ? countStepMs(result.best) : 1000)
  const closing = useSteps(game.endsAt, game.serverNow)
  const first = useFirstAttackers(game)
  const path = game.attack ?? draft.path
  const tiles = me ? path.map(cell => me.board[cell]) : []
  const word = spell(tiles)
  const ready = isWord(word, dictionary)
  const stage = stageOf(game, me, result.turns, opening, closing, draft.sending, ready && !draft.problem)
  const solo = game.mode === "solo"
  const won = !solo && standings(game.fighters)[0] === me
  const hidden = opening > 0 && result.turns === 0
  const counting = opening > 0 && result.turns > 0
  const ticks = counting ? Math.max(0, result.best + 1 - opening) : null

  const [intro] = useState(hidden)
  const cue = useEffectEvent(() => {
    if (result.turns === 0) tick(opening === 0 ? 6 : 4 - opening)
  })
  useEffect(() => {
    if (intro && opening <= 3) cue()
  }, [intro, opening])

  const count = useEffectEvent(() => {
    if (ticks) tick(ticks)
  })
  useEffect(() => count(), [ticks])

  const alarm = useEffectEvent(() => {
    if (stage === "missed") timeUp()
    if (stage === "picking" && closing) clock(closing)
  })
  useEffect(() => alarm(), [closing])

  const resend = useEffectEvent(() => {
    const unsent = path.join() !== (me?.spelling ?? []).join()
    if (!solo && stage === "picking" && unsent) void act("draft", { path, turn: game.turn })
  })
  useEffect(() => {
    if (online) resend()
  }, [online])

  const [watched] = useState(stage !== "summary")
  const celebrate = useEffectEvent(() => {
    if (watched && (won || solo)) fanfare()
  })
  useEffect(() => {
    if (stage === "summary") celebrate()
  }, [stage])

  if (stage === "summary") return <>
    <Summary game={game} me={me} act={act} busy={busy} lobby={lobby} ready={setReady} leave={leave}/>
    {watched && won && <Confetti/>}
  </>

  const picking = stage === "picking"
  const plays = me?.plays ?? []
  const last = stage === "reveal" ? plays.at(-1) : undefined
  const points = last ? Math.min(last.score, ticks ?? last.score) : scoreTiles(tiles)
  const spectating = stage === "spectating"
  const rivals = game.fighters.filter(fighter => fighter !== me)
  const living = rivals.filter(fighter => fighter.health > 0 || (counting && result.played.includes(fighter)))

  function toggle(cell: number) {
    const next = path.includes(cell) ? path.filter(entry => entry !== cell) : [...path, cell]
    setDraft({ ...emptyDraft(game.turn), path: next })
    tick(next.length)
    if (!solo && online) void act("draft", { path: next, turn: game.turn })
  }

  async function send(action: "submit" | "pass") {
    const { turn } = game
    setDraft({ turn, path: action === "submit" ? path : [], sending: true, problem: "" })
    const verdict = await act(action, action === "submit" ? { path, turn } : { turn })
    const problem = verdict?.feedback === "rejected" ? verdict.reason : ""
    if (problem) miss()
    if (verdict?.feedback === "accepted") score(word.length)
    setDraft(current => current.turn === turn ? { ...current, sending: false, problem } : current)
  }

  return <section className="book" data-stage={stage} data-solo={solo}>
    {picking && closing > 0 && <div key={closing} className="book-alarm" aria-hidden="true"/>}
    <header className="book-status">
      <h1>Turn {counting ? result.turns : game.turn}</h1>
      <Banner notice={describe(stage, game, me, result, first, counting)} seconds={closing}/>
    </header>
    {me && !spectating && <>
      <div className="book-arena">
        <div className="book-head">
          {!solo && <Plate fighter={me} ticks={ticks}/>}
          <Caption stage={stage} word={word} points={points} ready={ready} problem={draft.problem} last={last}/>
        </div>
        <Field me={me} path={path} open={picking} hidden={hidden} ready={ready && !draft.problem} last={last} ticks={ticks} toggle={toggle} opening={opening}/>
      </div>
      <div className="book-controls">
        <button type="button" className="btn primary" disabled={!picking || !ready} onClick={() => void send("submit")}>
          <AttackLabel stage={stage} solo={solo}/>
        </button>
        <button type="button" className="btn" disabled={!picking || busy} title="Score 0 this turn and replace your whole board" onClick={() => void send("pass")}>
          <Icon name="right"/>Pass
        </button>
      </div>
    </>}
    {solo ? <aside className="book-side">
      <Totals plays={plays}/>
      <div className="round-panel">
        {plays.length ? <History plays={plays}/> : <p className="round-empty">Your words will show up here.</p>}
      </div>
      <button type="button" className="btn round-end" disabled={busy || hidden} onClick={() => void act("end")}>End game</button>
    </aside> : <Rivals fighters={spectating ? living : rivals} result={result} ticks={ticks} hidden={hidden} spectating={spectating} dictionary={dictionary}/>}
  </section>
}

function Scoreboard({ game }: { game: BookView }) {
  const wins = new Map(game.roster.map(player => [player.id, player.wins]))
  const bestOf = (turn: number) => Math.max(...game.fighters.map(fighter => fighter.plays[turn]?.score ?? 0))
  return <ol className="book-standings" tabIndex={0} aria-label="Final standings">
    {standings(game.fighters).map((fighter, place) => {
      const trophies = wins.get(fighter.id)
      const fate = place === 0 ? `${fighter.health} health left` : `out on turn ${fighter.plays.length}`
      return <li key={fighter.id} data-you={fighter.id === game.youId}>
        <div className="book-rank">
          <span className="round-place" data-winner={place === 0}>{place + 1}</span>
          <span className="book-name" title={fighter.name}>
            <bdi className="truncate">{fighter.name}</bdi>
            {fighter.id === game.youId && <small>(you)</small>}
            {trophies !== undefined && <Wins count={trophies}/>}
          </span>
          <p><strong>{fighter.damage}</strong> damage dealt <small>{fate}</small></p>
        </div>
        <ol className="book-turns" aria-label={`Words by ${fighter.name}`}>
          {fighter.plays.map((play, turn) => <li key={turn} data-long={play !== null && play.tiles.length > 7}
            data-best={play !== null && play.score > 0 && play.score === bestOf(turn)}>
            <small aria-label={`Turn ${turn + 1}`}>{turn + 1}</small><Played play={play}/>
          </li>)}
        </ol>
      </li>
    })}
  </ol>
}

function Summary({ game, me, act, busy, lobby, ready, leave }: Pick<BookProps, "game" | "act" | "busy" | "lobby" | "ready" | "leave"> & { me?: Fighter }) {
  const plays = me?.plays ?? []
  const solo = game.mode === "solo"
  const winner = standings(game.fighters)[0]
  const played = lastTurn(game.fighters).turns
  const turns = played === 1 ? "1 turn" : `${played} turns`
  let title = <>Game complete!</>
  if (!solo) title = winner === me ? <>You won the match!</> : <><bdi className="truncate">{winner.name}</bdi> won the match!</>
  return <section className="book-summary" data-solo={solo}>
    <header>
      <h1>{title}</h1>
      <p>{solo ? `${turns} played` : `Match ${game.round} · ${turns}`}</p>
    </header>
    {solo ? <>
      <Totals plays={plays}/>
      <div className="round-panel">
        {plays.length ? <History plays={plays}/> : <p className="round-empty">No words this time.</p>}
      </div>
    </> : <Scoreboard game={game}/>}
    <footer>
      {game.roster.length > 1 && <p className="next-settings" role="status">
        {game.roster.filter(player => player.ready).length}/{game.roster.length - 1} ready
      </p>}
      <div className="round-actions">
        {game.youId === game.hostId ? <button type="button" className="btn primary" disabled={busy} onClick={() => void act("rematch")}>
          <Icon name="play"/>{solo ? "Play again" : "Next match"}
        </button> : <ReadyButton game={game} busy={busy} ready={ready}/>}
        <button type="button" className="btn" onClick={solo ? leave : lobby}>{solo ? "Home" : "Lobby"}</button>
      </div>
    </footer>
  </section>
}

export function BookRules() {
  return <>
    <p>Pick tiles from anywhere on your board, in any order, to spell a word of three letters or more. Each tile works once per word.</p>
    <p>There’s no clock until someone attacks. Then everyone else has five seconds. If time runs out while your letters spell a word, you attack with it.</p>
    <p>At the end of a turn, everyone’s points are counted together. Run out first and you lose 1 health for each point you’re behind.</p>
    <table><tbody>
      <tr><th>Tile</th><td>Plain</td><td>Gold ×2</td><td>Gray 0</td></tr>
      <tr><th>Points</th><td>1</td><td>2</td><td>0</td></tr>
    </tbody></table>
    <p>You start with {startingHealth} health, and the last one standing wins. Letters you use are replaced. Miss a turn or choose <strong>Pass</strong> to score 0 and replace your whole board.</p>
    <p>If you’re out, or you join mid-match, you watch every word as it’s spelled. You’ll play in the next match.</p>
    <p>Playing solo? No health and no clock. Aim for the best average per turn.</p>
  </>
}
