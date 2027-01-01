"use client"

import Link from "next/link"
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react"
import { useGameAudio } from "./audio"
import { Preview, type Verdict } from "./board"
import { Bot, Crown, Icon, Wins } from "./art"
import { BattleOptions } from "./battle"
import { boardSizes, botLevels, maxPlayers, botNames, readiness, roundDurations, ruleNames, rulesets, wordFiles, type BotLevel, type GameView, type Rules, type Session } from "./game"
import { RoomSocket, type GameReply, type SocketTicket } from "./live"
import { Book, BookRules } from "./book"
import { ImposterPreview, ImposterRules } from "./imposter/preview"
import { ReadyButton, Round } from "./round"
import { AccountButton } from "./profile"
import { PublicRooms } from "./rooms"
import { BookPreview } from "./tiles"
import type { BookView } from "./wordbook"

const skins = ["Lilac", "Citrus", "Lagoon", "Rose", "Graphite", "Forest"]
type Panel = "How to play" | "Skins" | "Battle bots" | "Public rooms" | "Create room" | "Join room" | "Leave game?" | "Room paused"
type Action = "solo" | "battle" | "create" | "join" | "submit" | "pass" | "draft" | "poll" | "start" | "rematch" | "end" | "leave" | "transfer" | "ready" | "settings" | "addBot" | "removeBot"
type Settings = Pick<GameView, "size" | "duration"> & { isPublic?: boolean; rules?: Rules }
const modes = ["buzz", "book", "imposter"] as const
type Mode = typeof modes[number]
const titles: Record<Mode, [string, string]> = { buzz: ["Word", "Buzz"], book: ["Word", "Book"], imposter: ["Imposter ", "Who"] }
type Fields = { path?: number[]; turn?: number } | { game?: "book" } | { playerId: string } | { level: BotLevel; rules?: Rules } | { ready: boolean } | { code: string } | { isPublic: boolean; game?: "book" } | Settings
type Transport = "http" | "restoring" | "live" | "reconnecting"

function savedRoom(): Session | null {
  const room = sessionStorage.getItem("room")
  return room ? JSON.parse(room) : null
}

function roomUrl(code: string) {
  const url = new URL(window.location.pathname, window.location.href)
  url.searchParams.set("room", code)
  return url
}

function setRoomUrl(code?: string) {
  const url = new URL(window.location.href)
  if (code) url.searchParams.set("room", code)
  else url.searchParams.delete("room")
  if (url.href !== window.location.href) window.history.replaceState(null, "", url)
}

function InviteLink({ code, compact = false }: { code: string; compact?: boolean }) {
  const [state, setState] = useState<"ready" | "copied" | "manual">("ready")
  const url = roomUrl(code)
  useEffect(() => {
    if (state !== "copied") return
    const timer = setTimeout(() => setState("ready"), 2000)
    return () => clearTimeout(timer)
  }, [state])
  async function copy() {
    try {
      await navigator.clipboard.writeText(url.href)
      setState("copied")
    } catch {
      setState("manual")
    }
  }
  if (state === "manual") return <input className="manual-link" readOnly aria-label="Invite link" value={url.href} onFocus={event => event.target.select()}/>
  const copied = state === "copied"
  return <button className={compact ? "icon-btn" : "btn"} title={url.href}
    aria-label={copied ? "Link copied" : "Copy invite link"} onClick={copy}>
    <Icon name={copied ? "check" : "link"}/>
    {!compact && <span>{url.host}{url.pathname}{url.search}</span>}
  </button>
}

function Dialog({ title, close, children }: { title: Panel; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  useEffect(() => {
    ref.current?.querySelector<HTMLInputElement>("input:placeholder-shown")?.focus()
  }, [title])
  return <dialog ref={ref} aria-labelledby="dialog-title" onCancel={event => { event.preventDefault(); close() }}
    onClick={e => { if (e.target === e.currentTarget) close() }}>
    <div className="panel">
      <div className="flex items-center justify-between gap-4">
        <h2 id="dialog-title">{title}</h2>
        <button aria-label="Close" onClick={close}><Icon name="close"/></button>
      </div>
      {children}
    </div>
  </dialog>
}

function Lobby({ game, start, transfer, addBot, removeBot, settings, ready, results, busy }: {
  game: GameView | BookView
  start: () => void
  transfer: (playerId: string) => void
  addBot: (level: BotLevel) => void
  removeBot: (playerId: string) => void
  settings: (options: Settings | { isPublic: boolean }) => void
  ready: (ready: boolean) => void
  results?: () => void
  busy: boolean
}) {
  const [notice, setNotice] = useState("")
  const [choosing, setChoosing] = useState<"leader" | "bot" | null>(null)
  const players = useRef<HTMLHeadingElement>(null)
  const leader = game.youId === game.hostId
  const { ready: readyCount, needed } = readiness(game.roster)
  const canTransfer = leader && needed > 0
  const canAddBot = leader && game.game !== "book" && game.roster.length < maxPlayers
  const selecting = canTransfer && choosing === "leader"
  const addingBot = canAddBot && choosing === "bot"
  const waiting = game.round === 0 && game.roster.length < 2
  let heading = `Players · ${game.roster.length}/${maxPlayers}`
  if (selecting) heading = "Choose a leader"
  if (addingBot) heading = "Choose a bot"
  const startLabel = game.round ? `Start ${game.game === "book" ? "match" : "round"} ${game.round + 1}` : "Start game"

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(game.code)
      setNotice("Room code copied!")
    } catch {
      setNotice("Share the code below")
    }
    window.setTimeout(() => setNotice(""), 2500)
  }

  return <section className="panel lobby">
    <div className="text-center">
      <p role="status">{notice || "Room code"}</p>
      <div className="invite">
        <button className="code" aria-label={`Copy room code ${game.code}`} onClick={copyCode}>{game.code}<Icon name="copy"/></button>
        <InviteLink code={game.code}/>
      </div>
    </div>
    <div className="room-settings">
      {game.game !== "book" && <><label>Board
        <select value={game.size} disabled={!leader || busy} onChange={event => settings({ size: Number(event.target.value), duration: game.duration })}>
          {boardSizes.map(size => <option key={size} value={size}>{size} × {size}</option>)}
        </select>
      </label>
      <label>Time
        <select value={game.duration} disabled={!leader || busy} onChange={event => settings({ size: game.size, duration: Number(event.target.value) })}>
          {roundDurations.map(time => <option key={time} value={time}>{time} sec</option>)}
        </select>
      </label></>}
      <label>Room
        <select value={game.isPublic ? "public" : "private"} disabled={!leader || busy}
          onChange={event => {
            const isPublic = event.target.value === "public"
            settings(game.game === "book" ? { isPublic } : { size: game.size, duration: game.duration, isPublic })
          }}>
          <option value="private">Private</option>
          <option value="public">Public</option>
        </select>
      </label>
      {game.game !== "book" && <><label>Rules
        <select value={game.rules} disabled={!leader || busy} aria-describedby="rules-summary" onChange={event => {
          const rules = ruleNames.find(rule => rule === event.target.value)
          settings({ size: game.size, duration: game.duration, rules })
        }}>
          {ruleNames.map(rule => <option key={rule} value={rule}>{rulesets[rule].name}</option>)}
        </select>
      </label>
      <p id="rules-summary">{rulesets[game.rules].summary}</p></>}
    </div>
    <div>
      <div className="roster-heading">
        <h3 ref={players} tabIndex={-1}>{heading}</h3>
        {canAddBot && !selecting && <button disabled={busy} onClick={() => setChoosing(addingBot ? null : "bot")}>{addingBot ? "Cancel" : "Add bot"}</button>}
        {canTransfer && !addingBot && <button disabled={busy} onClick={() => setChoosing(selecting ? null : "leader")}>{selecting ? "Cancel" : "Pass crown"}</button>}
      </div>
      {addingBot && <div className="bot-levels">
        {botNames.map(level => <button key={level} disabled={busy} onClick={() => {
          players.current?.focus()
          setChoosing(null)
          addBot(level)
        }}><Icon name="bee"/><strong>{botLevels[level].name}</strong><small>{botLevels[level].summary}</small></button>)}
      </div>}
      {!addingBot && <ul className="grid grid-cols-2 gap-2">
        {game.roster.map(player => {
          const crowned = player.id === game.hostId
          const label = <>
            {crowned && <Crown/>}
            {player.bot && <Bot level={player.bot}/>}
            {player.ready && !player.bot && <span className="ready-check" role="img" aria-label="Ready" title="Ready"><Icon name="check"/></span>}
            <bdi className="truncate">{player.name}</bdi>
            {player.id === game.youId && <small>(you)</small>}
            {game.round > 0 && <Wins count={player.wins}/>}
          </>
          return <li key={player.id} title={player.name}>
            {selecting && !crowned && !player.bot
              ? <button disabled={busy} aria-label={`Make ${player.name} leader`} onClick={() => {
                setChoosing(null)
                transfer(player.id)
              }}>{label}</button>
              : <div>{label}{leader && player.bot && !selecting && <button className="remove" disabled={busy}
                aria-label={`Remove ${player.name}`} title={`Remove ${player.name}`} onClick={() => {
                  players.current?.focus()
                  removeBot(player.id)
                }}><Icon name="close"/></button>}</div>}
          </li>
        })}
      </ul>}
      {needed > 0 && <p className="ready-count" role="status">{readyCount} of {needed} ready · Leader can start anytime</p>}
    </div>
    <div className="lobby-actions">
      {results && <button className="btn" onClick={results}>Results</button>}
      {leader ? <button className="btn primary" disabled={busy || waiting || selecting} onClick={start}>
        {waiting ? "Waiting for players…" : startLabel}
      </button> : <ReadyButton game={game} busy={busy} ready={ready}/>}
    </div>
  </section>
}

export default function Home() {
  const [skin, setSkin] = useState(skins[0])
  const [panel, setPanel] = useState<Panel | null>(null)
  const [name, setName] = useState("")
  const [code, setCode] = useState("")
  const [listed, setListed] = useState(false)
  const [battle, setBattle] = useState<{ level: BotLevel; rules: Rules }>({ level: "hornet", rules: "sting" })
  const [mode, setMode] = useState<Mode>("buzz")
  const [game, setGame] = useState<GameView | BookView | null>(null)
  const [lobbyRound, setLobbyRound] = useState<number | null>(null)
  const [transport, setTransport] = useState<Transport>("http")
  const restoring = transport === "restoring"
  const [paused, setPaused] = useState(false)
  const [joinAt, setJoinAt] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const timer = useRef<number>(0)
  const session = useRef<Session | null>(null)
  const socket = useRef<RoomSocket | null>(null)
  const generation = useRef(0)
  const [dictionary, setDictionary] = useState<ReadonlySet<string>>()

  const active = game?.phase === "countdown" || game?.phase === "playing"
  const audio = useGameAudio(active)

  function open(next: Panel | null) {
    setError("")
    setPanel(next)
  }

  function openCreate(isPublic: boolean) {
    setListed(isPublic)
    open("Create room")
  }

  function disconnect() {
    generation.current++
    const previous = socket.current
    socket.current = null
    previous?.close()
  }

  function home() {
    disconnect()
    session.current = null
    sessionStorage.removeItem("room")
    setRoomUrl()
    setTransport("http")
    setBusy(false)
    setJoinAt(null)
    setPaused(false)
    setGame(null)
    setLobbyRound(null)
    open(null)
  }

  function warn(message: string) {
    setError(message)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setError(""), 2600)
  }

  function updateGame(next: GameView | BookView) {
    setMode(next.game ?? "buzz")
    if (next.phase === "countdown" || next.phase === "playing") setPaused(false)
    setGame(previous => {
      if (previous && previous.revision > next.revision) return previous
      if (previous && previous.revision === next.revision && previous.serverNow > next.serverNow) return previous
      if (next.game === "book" || previous?.game === "book") return next
      if (previous?.phase === "results" && next.phase === "results" && previous.round === next.round && !next.solutions.length) {
        return { ...next, solutions: previous.solutions }
      }
      return next
    })
  }

  async function request(command: { action: Action }, current: Session | null, version: number) {
    const previous = socket.current
    if (current && command.action !== "poll") {
      if (previous) return previous.send(command)
      if (transport === "reconnecting") throw new Error("Reconnecting")
    }
    const response = await fetch("/api/game", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...current, ...command }),
      signal: AbortSignal.timeout(15_000),
    })
    const data: GameReply | SocketTicket = await response.json()
    if (generation.current !== version || session.current !== current || previous !== socket.current) return
    if (!("socket" in data)) {
      if ("game" in data) {
        socket.current = null
        previous?.close()
        setTransport("http")
      }
      return { status: response.status, data }
    }
    let connected = false
    const connection = new RoomSocket(data, next => {
      if (socket.current === connection) updateGame(next)
    }, event => {
      if (socket.current !== connection) return
      if (event.code === 4001) {
        home()
        warn(event.reason || "Your game session has ended.")
      } else if (connected && session.current) {
        setTransport("reconnecting")
      }
    })
    socket.current = connection
    previous?.close()
    const frame = await connection.initial
    if (socket.current !== connection) return
    if ("game" in frame.data) {
      connected = true
      setTransport("live")
    } else {
      socket.current = null
      connection.close()
    }
    return frame
  }

  async function act(action: Action, fields?: Fields): Promise<Verdict | void> {
    const current = session.current
    const version = generation.current
    const entering = action === "solo" || action === "battle" || action === "create" || action === "join"
    const playerName = action === "solo" ? "You" : name
    const target = fields && "code" in fields ? fields.code : code
    const body = entering
      ? { action, name: playerName, code, ...fields }
      : { action, round: game?.round, settingsRevision: game?.settingsRevision, ...fields, hasResults: game?.phase === "results" }
    const blocking = action !== "poll" && action !== "submit" && action !== "draft"
    if (entering || action === "start" || action === "rematch") audio.unlock()
    if (blocking) setBusy(true)
    try {
      let response = await request(body, current, version)
      if (response?.status === 409 && (action === "create" || action === "battle" || action === "solo")) {
        response = await request(body, current, version)
      }
      if (!response || session.current !== current || generation.current !== version) return
      const { data } = response
      if ("error" in data) {
        if (action === "join" && data.retryAfterMs) {
          setCode(target)
          setRoomUrl(target)
          open("Join room")
          setJoinAt(Date.now() + data.retryAfterMs)
          return
        }
        if (action === "submit" && [400, 409].includes(response.status)) {
          return { feedback: "rejected", reason: data.error }
        }
        if (action === "draft" && response.status === 409) return
        if (current && [400, 403, 404].includes(response.status) && (action === "poll" || action === "leave")) {
          home()
          if ((restoring && current.code === code) || (game?.mode === "multi" && action === "poll" && response.status === 403)) {
            setCode(current.code)
            setRoomUrl(current.code)
            open("Join room")
          }
        }
        warn(data.error)
        return
      }
      if ("ok" in data) return home()
      if (data.session || restoring) setRoomUrl(data.game.mode === "multi" ? data.game.code : undefined)
      if (data.session) {
        session.current = data.session
        if (data.game.phase === "results") setLobbyRound(data.game.round)
        sessionStorage.setItem("room", JSON.stringify(data.session))
        if (action !== "solo") {
          setName(name.trim())
          localStorage.setItem("name", name.trim())
        }
        open(null)
      }
      updateGame(data.game)
      if (action === "submit") return { feedback: "accepted" }
    } catch {
      if (session.current === current && generation.current === version) warn("Couldn’t reach the game. Check your connection.")
    } finally {
      if (blocking && generation.current === version) setBusy(false)
    }
  }

  const poll = useEffectEvent(() => act("poll"))
  const dropConnection = useEffectEvent(() => {
    if (!session.current || !socket.current) return
    disconnect()
    setTransport("reconnecting")
  })
  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key === "signout") dropConnection()
    }
    function hide() {
      dropConnection()
    }
    window.addEventListener("storage", sync)
    window.addEventListener("pagehide", hide)
    return () => {
      window.removeEventListener("storage", sync)
      window.removeEventListener("pagehide", hide)
    }
  }, [])
  const retryJoin = useEffectEvent(() => {
    setJoinAt(null)
    void act("join")
  })

  useEffect(() => {
    if (!joinAt) return
    const timeout = window.setTimeout(retryJoin, Math.max(0, joinAt - Date.now()))
    return () => window.clearTimeout(timeout)
  }, [joinAt])

  useEffect(() => {
    const controller = new AbortController()
    async function loadWords() {
      try {
        const lists = await Promise.all(wordFiles.map(async file => {
          const response = await fetch(`/${file}`, { signal: controller.signal })
          if (!response.ok || !response.headers.get("content-type")?.includes("text/plain")) {
            throw new Error(`Could not load ${file}.`)
          }
          return response.text()
        }))
        setDictionary(new Set(lists.join("\n").toUpperCase().split(/\s+/)))
      } catch (error) {
        if (!controller.signal.aborted) console.warn("Using server word checks only.", error)
      }
    }
    void loadWords()
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const savedSkin = localStorage.getItem("skin")
      if (savedSkin && skins.includes(savedSkin)) setSkin(savedSkin)
      setName(localStorage.getItem("name") ?? "")
      const saved = savedRoom()
      const invite = new URLSearchParams(window.location.search).get("room")
      if (invite !== null) {
        if (/^[a-z]{4}$/i.test(invite)) setCode(invite.toUpperCase())
        else setError("Invalid invite. Enter a four-letter room code.")
        if (invite.toUpperCase() !== saved?.code) {
          setPanel("Join room")
          return
        }
      }
      if (saved) {
        session.current = saved
        setTransport("restoring")
      }
    })
    return () => {
      cancelAnimationFrame(frame)
      disconnect()
      window.clearTimeout(timer.current)
    }
  }, [])

  const multi = game?.mode === "multi"
  const book = game?.game === "book"
  const contestants = game?.game === "book" ? game.fighters : game?.players
  const played = contestants?.some(player => player.id === game?.youId)
  const inLobby = game?.phase === "lobby" || (multi && game?.phase === "results" && ((!book && !played) || lobbyRound === game.round))
  const remaining = active && game.endsAt ? Math.max(0, game.endsAt - game.serverNow) : null
  const waiting = multi && !active
  const seats = game?.roster.length
  const pausedRoom = paused && waiting
  const idleMinutes = game?.isPublic ? 10 : 2
  useEffect(() => {
    if (!waiting || pausedRoom || transport === "reconnecting") return
    let idle: number
    function reset() {
      window.clearTimeout(idle)
      idle = window.setTimeout(() => {
        if (transport === "live") disconnect()
        setPaused(true)
      }, idleMinutes * 60_000)
    }
    reset()
    window.addEventListener("pointerdown", reset)
    window.addEventListener("keydown", reset)
    return () => {
      window.clearTimeout(idle)
      window.removeEventListener("pointerdown", reset)
      window.removeEventListener("keydown", reset)
    }
  }, [transport, waiting, pausedRoom, seats, idleMinutes])

  useEffect(() => {
    if (transport !== "live" || remaining === null) return
    const timeout = window.setTimeout(() => setTransport("reconnecting"), remaining + 1500)
    return () => window.clearTimeout(timeout)
  }, [transport, remaining])

  useEffect(() => {
    if (transport !== "reconnecting" && transport !== "restoring") return
    let stopped = false
    let running = false
    let delay = 500
    let timeout = window.setTimeout(reconnect, 0)
    async function reconnect() {
      if (stopped || running) return
      window.clearTimeout(timeout)
      running = true
      await poll()
      running = false
      if (stopped) return
      timeout = window.setTimeout(reconnect, delay)
      delay = Math.min(8000, delay * 2)
    }
    function visible() {
      if (!document.hidden) void reconnect()
    }
    document.addEventListener("visibilitychange", visible)
    window.addEventListener("online", reconnect)
    return () => {
      stopped = true
      window.clearTimeout(timeout)
      document.removeEventListener("visibilitychange", visible)
      window.removeEventListener("online", reconnect)
    }
  }, [transport])

  useEffect(() => {
    if (transport !== "http" || pausedRoom || (!multi && remaining === null)) return
    let stopped = false
    let running = false
    let timeout: number
    const deadline = remaining === null ? Infinity : Date.now() + remaining
    function interval() {
      if (multi && document.hidden) return 20_000
      if (!waiting) return book ? 1000 : 2500
      return seats === 1 ? 5000 : 2000
    }
    function schedule() {
      const untilEnd = Math.max(0, deadline - Date.now())
      const delay = multi ? Math.min(interval(), untilEnd) : untilEnd
      timeout = window.setTimeout(refresh, delay)
    }
    async function refresh() {
      if (running) return
      running = true
      await poll()
      running = false
      if (!stopped) timeout = window.setTimeout(refresh, interval())
    }
    function visibility() {
      if (running) return
      window.clearTimeout(timeout)
      if (document.hidden) schedule()
      else void refresh()
    }
    schedule()
    if (multi) document.addEventListener("visibilitychange", visibility)
    return () => {
      stopped = true
      clearTimeout(timeout)
      document.removeEventListener("visibilitychange", visibility)
    }
  }, [transport, remaining, multi, seats, waiting, pausedRoom, book])

  function close() {
    if (busy && (panel === "Join room" || panel === "Public rooms")) return
    if (panel === "Join room") {
      setJoinAt(null)
      setRoomUrl()
      const saved = savedRoom()
      if (saved) {
        session.current = saved
        setTransport("restoring")
      }
    }
    open(null)
  }
  const leave = () => transport === "reconnecting" ? home() : act("leave")
  function resume() {
    setPaused(false)
    setTransport("reconnecting")
  }
  const ready = (ready: boolean) => act("ready", { ready })
  const wordBook = mode === "book"
  const chosen = wordBook ? "book" : undefined
  return <main data-skin={skin}>
    <header className="flex items-center justify-between">
      {game ? <button className="utility" onClick={() => active && played ? open("Leave game?") : leave()}>
        <Icon name="back"/>{game.phase === "results" && !multi ? "Home" : "Leave"}
      </button> : <button className="utility" aria-label="How to play" onClick={() => open("How to play")}><Icon name="help"/><span>How to play</span></button>}
      <div className="flex items-center gap-3">
        {multi && !inLobby && <InviteLink code={game.code} compact/>}
        <button className="utility" onClick={() => open("Skins")}><Icon name="palette"/>Skins</button>
        <button className="icon-btn music" aria-label="Background music" aria-pressed={audio.music}
          title={audio.music ? "Turn music off" : "Play music during rounds"} onClick={audio.toggleMusic}>
          <Icon name="music"/>
        </button>
        <button className="icon-btn" aria-label={audio.sound ? "Mute effects" : "Enable effects"} onClick={audio.toggleSound}>
          <Icon name={audio.sound ? "sound" : "muted"}/>
        </button>
        {!game && !restoring && <AccountButton/>}
      </div>
    </header>
    <div className="stage">
      {transport === "reconnecting" && <p role="status">Reconnecting to your game…</p>}
      {restoring && <section className="panel">
        <p role="status">Reconnecting to your game…</p>
        <button className="btn" onClick={home}>Back to home</button>
      </section>}
      {!game && !restoring && <section className="home">
        <div className="intro">
          <div className="games" role="group" aria-label="Choose a game">
            {modes.map(option => <button key={option} type="button" aria-pressed={mode === option}
              onClick={() => setMode(option)}>{titles[option].join("")}</button>)}
          </div>
          <h1 data-long={mode === "imposter"}>{titles[mode][0]}<span>{titles[mode][1]}</span></h1>
          {mode === "buzz" && <p>Find words in 90 seconds. Long ones can <strong>sting your rivals.</strong></p>}
          {wordBook && <p>Spell the best word from shared letters. <strong>Outscore your rivals to hit them.</strong></p>}
          {mode === "imposter" && <p>Pass one phone around. Everyone knows the word <strong>except the imposter.</strong></p>}
        </div>
        {mode === "buzz" && <Preview/>}
        {wordBook && <BookPreview/>}
        {mode === "imposter" && <ImposterPreview/>}
        {mode === "imposter" ? <div className="actions">
          <Link className="btn primary wide" href="/imposter"><Icon name="play"/>Set up players</Link>
          <button className="btn wide" onClick={() => open("How to play")}><Icon name="help"/>How to play</button>
        </div> : <div className="actions">
          {!wordBook && <button className="btn battle wide" disabled={busy} onClick={() => open("Battle bots")}><Icon name="bee"/>Battle bots</button>}
          <button className="btn primary" disabled={busy} onClick={() => act("solo", { game: chosen })}><Icon name="play"/>Play solo</button>
          <button className="btn" disabled={busy} onClick={() => open("Public rooms")}><Icon name="globe"/>Public rooms</button>
          <button className="btn" disabled={busy} onClick={() => openCreate(false)}><Icon name="group"/>Create room</button>
          <button className="btn" disabled={busy} onClick={() => open("Join room")}><Icon name="join"/>Join room</button>
        </div>}
      </section>}
      {game && inLobby && <Lobby key={game.hostId} game={game} busy={busy}
        settings={options => act("settings", options)} ready={ready}
        start={() => act(game.round ? "rematch" : "start")}
        transfer={playerId => act("transfer", { playerId })}
        addBot={level => act("addBot", { level })} removeBot={playerId => act("removeBot", { playerId })}
        results={game.phase === "results" && (book || played) ? () => setLobbyRound(null) : undefined}/>}
      {game?.game === "book" && !inLobby && <Book key={game.round} game={game} act={act} busy={busy} online={transport !== "reconnecting"} dictionary={dictionary} ready={ready}
        tick={audio.tick} score={audio.score} miss={audio.miss}
        clock={audio.clock} timeUp={audio.timeUp} fanfare={audio.fanfare} leave={leave} lobby={() => setLobbyRound(game.round)}/>}
      {game && game.game !== "book" && !inLobby && <Round key={game.round} game={game} act={act} busy={busy} dictionary={dictionary} ready={ready}
        tick={audio.tick} score={audio.score} miss={audio.miss} buzz={audio.buzz}
        clock={audio.clock} timeUp={audio.timeUp} fanfare={audio.fanfare} leave={leave} lobby={() => setLobbyRound(game.round)}/>}
    </div>
    {pausedRoom && !panel && <Dialog title="Room paused" close={resume}>
      <p>Updates paused after {idleMinutes} minutes of inactivity. Your seat may have expired.</p>
      <button className="btn primary" onClick={resume}>Resume</button>
    </Dialog>}
    {panel && <Dialog title={panel} close={close}>
      {panel === "How to play" && wordBook && <BookRules/>}
      {panel === "How to play" && mode === "imposter" && <ImposterRules/>}
      {panel === "How to play" && mode === "buzz" && <>
        <p>Drag across neighboring letters, including diagonals. Use each tile once. Green means you’ve found a new word. Lift to submit or keep tracing for more points.</p>
        <p>Share a link or code with up to eleven friends. The leader can start rounds, add bots or pass the crown. Each top scorer earns a trophy if at least two players finish and someone scores.</p>
        <p className="rules-help">In <strong>Claim</strong>, only the first player to find a word scores it. In <strong>Sting</strong>, words of five or more letters stick your top rival’s tiles in honey for five seconds.</p>
        <table><tbody>
          <tr><th>Letters</th><td>3</td><td>4</td><td>5</td><td>6</td></tr>
          <tr><th>Points</th><td>100</td><td>400</td><td>800</td><td>1,400</td></tr>
        </tbody></table>
        <p>Each letter after six adds 400 points. Select a solution after the round to see its path.</p>
        <small>ENABLE by Alan Beale and M. Leo Cooper, with additional words from Cooper’s YAWL.</small>
      </>}
      {panel === "Skins" && <div className="skins grid grid-cols-2 gap-3">
        {skins.map(option => <button data-skin={option} key={option} aria-pressed={skin === option}
          onClick={() => { setSkin(option); localStorage.setItem("skin", option) }}>
          <span className="sample"><b>A</b><b>B</b></span>
          {option}{skin === option && <Icon name="check"/>}
        </button>)}
      </div>}
      {(panel === "Battle bots" || panel === "Public rooms" || panel === "Join room" || panel === "Create room") && <form className="grid gap-4" onSubmit={event => {
        event.preventDefault()
        if (busy || joinAt) return
        if (panel === "Battle bots") void act("battle", battle)
        if (panel === "Join room") void act("join")
        if (panel === "Create room") void act("create", { isPublic: listed, game: chosen })
      }}>
        <label>Display name<input disabled={busy || !!joinAt} required autoComplete="nickname" maxLength={24} value={name} placeholder="Choose your name" onChange={e => setName(e.target.value)}/>
          {panel !== "Battle bots" && <small>Shown to everyone in the room. Guests welcome.</small>}
        </label>
        {panel === "Battle bots" && <BattleOptions value={battle} choose={setBattle} busy={busy}/>}
        {panel === "Join room" && <label>Room code<input disabled={busy || !!joinAt} required minLength={4} maxLength={4} autoCapitalize="characters" placeholder="ABCD" value={code} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))}/></label>}
        {panel === "Create room" && <label className="check">
          <input type="checkbox" disabled={busy} checked={listed} onChange={event => setListed(event.target.checked)}/>List this room publicly
        </label>}
        {panel === "Public rooms" && <PublicRooms game={chosen} busy={busy} join={code => void act("join", { code })} create={() => openCreate(true)}/>}
        {joinAt && <>
          <p role="status">Round in progress. We’ll try to join when it ends.</p>
          <button className="btn" type="button" onClick={() => setJoinAt(null)}>Cancel wait</button>
        </>}
        {!joinAt && panel !== "Public rooms" && <button className="btn primary" disabled={busy || !name.trim() || (panel === "Join room" && code.length !== 4)}>{panel}</button>}
      </form>}
      {panel === "Leave game?" && <>
        <p>You’ll lose your progress in this {book ? "match" : "round"}.</p>
        <button className="btn primary" onClick={leave}>Leave game</button>
      </>}
      {error && <p role="alert">{error}</p>}
    </Dialog>}
    {!panel && error && <div role="alert" className="toast">{error}</div>}
  </main>
}
