"use client"

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react"
import { useGameAudio } from "./audio"
import { Preview } from "./board"
import { Crown, Icon } from "./art"
import { wordProblem, type GameView, type Session } from "./game"
import { Round } from "./round"
import { ProfilePanel } from "./profile"

const skins = ["Lilac", "Citrus", "Lagoon", "Rose", "Graphite", "Forest"]
type Panel = "How to play" | "Skins" | "Create room" | "Join room" | "Leave game?" | "Profile"
type Action = "solo" | "create" | "join" | "submit" | "poll" | "start" | "rematch" | "end" | "leave" | "transfer"
type Reply = { game: GameView; session?: Session } | { error: string } | { ok: true }

function savedRoom(): Session | null {
  const room = sessionStorage.getItem("room")
  return room ? JSON.parse(room) : null
}

function clearInvite() {
  const url = new URL(window.location.href)
  if (!url.searchParams.has("room")) return
  url.searchParams.delete("room")
  window.history.replaceState(window.history.state, "", url)
}

function Dialog({ title, close, children }: { title: Panel; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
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

function Lobby({ game, start, transfer, results, busy }: {
  game: GameView
  start: () => void
  transfer: (playerId: string) => void
  results?: () => void
  busy: boolean
}) {
  const [notice, setNotice] = useState("")
  const [manualLink, setManualLink] = useState("")
  const [choosing, setChoosing] = useState(false)
  const leader = game.youId === game.hostId
  const canTransfer = leader && game.roster.length > 1
  const selecting = canTransfer && choosing
  const waiting = game.round === 0 && game.roster.length < 2
  const startLabel = game.round ? `Start round ${game.round + 1}` : "Start game"

  async function copy(link: boolean) {
    const invite = new URL("/", window.location.href)
    invite.searchParams.set("room", game.code)
    try {
      await navigator.clipboard.writeText(link ? invite.href : game.code)
      setNotice(link ? "Invite link copied!" : "Room code copied!")
    } catch {
      if (link) setManualLink(invite.href)
      else setNotice("Share the code below")
    }
    window.setTimeout(() => setNotice(""), 2500)
  }

  return <section className="panel lobby">
    <div className="text-center">
      <p role="status">{notice || "Room code"}</p>
      <div className="invite">
        <button className="code" aria-label={`Copy room code ${game.code}`} onClick={() => copy(false)}>{game.code}<Icon name="copy"/></button>
        {manualLink
          ? <input readOnly aria-label="Invite link" value={manualLink} onFocus={event => event.target.select()}/>
          : <button className="btn" onClick={() => copy(true)}><Icon name="link"/>Copy invite link</button>}
      </div>
    </div>
    <div>
      <div className="roster-heading">
        <h3>{selecting ? "Choose a leader" : `Players · ${game.roster.length}/8`}</h3>
        {canTransfer && <button disabled={busy} onClick={() => setChoosing(!choosing)}>{selecting ? "Cancel" : "Pass crown"}</button>}
      </div>
      <ul className="grid grid-cols-2 gap-2">
        {game.roster.map(player => {
          const crowned = player.id === game.hostId
          const label = <>{crowned && <Crown/>}<bdi className="truncate">{player.name}</bdi>{player.id === game.youId && <small>(you)</small>}</>
          return <li key={player.id} title={player.name}>
            {selecting && !crowned
              ? <button disabled={busy} aria-label={`Make ${player.name} leader`} onClick={() => {
                setChoosing(false)
                transfer(player.id)
              }}>{label}</button>
              : <div>{label}</div>}
          </li>
        })}
      </ul>
    </div>
    <div className="lobby-actions">
      {results && <button className="btn" onClick={results}>Results</button>}
      {leader ? <button className="btn primary" disabled={busy || waiting || selecting} onClick={start}>
        {waiting ? "Waiting for players…" : startLabel}
      </button> : <p role="status">Waiting for the leader to start…</p>}
    </div>
  </section>
}

export default function Home() {
  const [skin, setSkin] = useState(skins[0])
  const [panel, setPanel] = useState<Panel | null>(null)
  const [name, setName] = useState("")
  const [code, setCode] = useState("")
  const [game, setGame] = useState<GameView | null>(null)
  const [lobbyRound, setLobbyRound] = useState<number | null>(null)
  const [restoring, setRestoring] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const timer = useRef<number>(0)
  const session = useRef<Session | null>(null)
  const dictionary = useRef<Set<string> | undefined>(undefined)

  const audio = useGameAudio(game?.phase === "playing")

  function open(next: Panel | null) {
    if (panel === "Join room") clearInvite()
    setError("")
    setPanel(next)
  }

  function home() {
    session.current = null
    sessionStorage.removeItem("room")
    setRestoring(false)
    setGame(null)
    setLobbyRound(null)
    open(null)
  }

  function warn(message: string) {
    setError(message)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setError(""), 2600)
  }

  async function act(action: Action, fields?: { path: number[] } | { playerId: string }) {
    const current = session.current
    if (game && fields && "path" in fields) {
      const word = fields.path.map(index => game.board[index]).join("")
      const problem = wordProblem(word, game.found, dictionary.current)
      if (problem) return problem
    }
    const entering = action === "solo" || action === "create" || action === "join"
    const playerName = action === "solo" ? "You" : name
    const body = entering
      ? { action, name: playerName, code }
      : { ...current, action, round: game?.round, ...fields, hasResults: game?.phase === "results" }
    const blocking = action !== "poll" && action !== "submit"
    if (entering || action === "start" || action === "rematch") audio.unlock()
    if (blocking) setBusy(true)
    try {
      const response = await fetch("/api/game", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const data: Reply = await response.json()
      if (session.current !== current) return
      if ("error" in data) {
        if (action === "submit" && [400, 409].includes(response.status)) return data.error
        if (current && [400, 403, 404].includes(response.status) && (action === "poll" || action === "leave")) {
          home()
          if (restoring && current.code === code) open("Join room")
        }
        warn(data.error)
        return
      }
      if ("ok" in data) return home()
      setRestoring(false)
      if (data.session) {
        session.current = data.session
        sessionStorage.setItem("room", JSON.stringify(data.session))
        if (action !== "solo") {
          setName(name.trim())
          localStorage.setItem("name", name.trim())
        }
        open(null)
      }
      setGame(previous => {
        if (previous && previous.revision > data.game.revision) return previous
        if (previous && previous.revision === data.game.revision && previous.serverNow > data.game.serverNow) return previous
        if (previous?.phase === "results" && previous.round === data.game.round) {
          return { ...data.game, solutions: previous.solutions }
        }
        return data.game
      })
    } catch {
      warn("Couldn’t reach the game. Check your connection.")
    } finally {
      if (blocking) setBusy(false)
    }
  }

  const poll = useEffectEvent(() => act("poll"))

  useEffect(() => {
    const controller = new AbortController()
    async function loadWords() {
      try {
        const response = await fetch("/enable1.txt", { signal: controller.signal })
        if (!response.ok || !response.headers.get("content-type")?.includes("text/plain")) {
          throw new Error("Could not load the word list.")
        }
        const words = await response.text()
        dictionary.current = new Set(words.toUpperCase().split(/\s+/))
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
        clearInvite()
      }
      if (saved) {
        session.current = saved
        setRestoring(true)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  const multi = game?.mode === "multi"
  const played = game?.players.some(player => player.id === game.youId)
  const inLobby = game?.phase === "lobby" || (multi && game?.phase === "results" && (!played || lobbyRound === game.round))
  const remaining = !multi && game?.phase === "playing" && game.endsAt ? game.endsAt - game.serverNow : null
  useEffect(() => {
    if (!restoring && !multi && remaining === null) return
    let stopped = false
    async function refresh() {
      await poll()
      if (!stopped) timeout = setTimeout(refresh, 1000)
    }
    const delay = multi ? 1000 : Math.max(0, remaining ?? 0)
    let timeout = setTimeout(refresh, delay)
    return () => {
      stopped = true
      clearTimeout(timeout)
    }
  }, [multi, remaining, restoring])

  function close() {
    if (panel === "Join room") {
      if (busy) return
      const saved = savedRoom()
      if (saved) {
        session.current = saved
        setRestoring(true)
      }
    }
    open(null)
  }
  const leave = () => act("leave")
  return <main data-skin={skin}>
    <header className="flex items-center justify-between">
      {game ? <button className="utility" onClick={() => game.phase === "playing" ? open("Leave game?") : leave()}>
        <Icon name="back"/>{game.phase === "results" && !multi ? "Home" : "Leave"}
      </button> : <button className="utility" aria-label="How to play" onClick={() => open("How to play")}><Icon name="help"/><span>How to play</span></button>}
      <div className="flex items-center gap-3">
        {!game && !restoring && <button className="utility" onClick={() => open("Profile")}><Icon name="person"/>Profile</button>}
        <button className="utility" onClick={() => open("Skins")}><Icon name="palette"/>Skins</button>
        <button className="icon-btn music" aria-label="Background music" aria-pressed={audio.music}
          title={audio.music ? "Turn music off" : "Play music during rounds"} onClick={audio.toggleMusic}>
          <Icon name="music"/>
        </button>
        <button className="icon-btn" aria-label={audio.sound ? "Mute effects" : "Enable effects"} onClick={audio.toggleSound}>
          <Icon name={audio.sound ? "sound" : "muted"}/>
        </button>
      </div>
    </header>
    <div className="stage">
      {restoring && <section className="panel">
        <p role="status">Reconnecting to your game…</p>
        <button className="btn" onClick={home}>Back to home</button>
      </section>}
      {!game && !restoring && <section className="home">
        <div className="intro">
          <h1>Word<span>Buzz</span></h1>
          <p>Connect letters and find as many words as you can in <strong>90 seconds.</strong></p>
        </div>
        <Preview/>
        <div className="actions">
          <button className="btn primary" disabled={busy} onClick={() => act("solo")}><Icon name="play"/>Play solo</button>
          <button className="btn" disabled={busy} onClick={() => open("Create room")}><Icon name="group"/>Create room</button>
          <button className="btn" disabled={busy} onClick={() => open("Join room")}><Icon name="join"/>Join room</button>
        </div>
      </section>}
      {game && inLobby && <Lobby key={game.hostId} game={game} busy={busy}
        start={() => act(game.round ? "rematch" : "start")}
        transfer={playerId => act("transfer", { playerId })}
        results={game.phase === "results" && played ? () => setLobbyRound(null) : undefined}/>}
      {game && !inLobby && <Round key={game.phase + game.round} game={game} act={act} busy={busy}
        tick={audio.tick} score={audio.score} miss={audio.miss} leave={leave} lobby={() => setLobbyRound(game.round)}/>}
    </div>
    {panel && <Dialog title={panel} close={close}>
      {panel === "Profile" && <ProfilePanel onName={value => {
        if (!value) {
          localStorage.removeItem("name")
          setName("")
        } else if (!name) setName(value.slice(0, 24))
      }}/>}
      {panel === "How to play" && <>
        <p>Drag across neighboring letters, including diagonals. Use each tile once per word. Lift to submit a word of three or more letters.</p>
        <p>Race up to seven friends. Share your invite link or room code. The crowned leader starts each round and can pass the crown in the lobby.</p>
        <table><tbody>
          <tr><th>Letters</th><td>3</td><td>4</td><td>5</td><td>6</td></tr>
          <tr><th>Points</th><td>100</td><td>400</td><td>800</td><td>1,400</td></tr>
        </tbody></table>
        <p>Each letter after six adds 400 points. Select a solution after the round to see its path.</p>
        <small>ENABLE word list by Alan Beale and M. Leo Cooper</small>
      </>}
      {panel === "Skins" && <div className="skins grid grid-cols-2 gap-3">
        {skins.map(option => <button data-skin={option} key={option} aria-pressed={skin === option}
          onClick={() => { setSkin(option); localStorage.setItem("skin", option) }}>
          <span className="sample"><b>A</b><b>B</b></span>
          {option}{skin === option && <Icon name="check"/>}
        </button>)}
      </div>}
      {(panel === "Join room" || panel === "Create room") && <form className="grid gap-4" onSubmit={event => {
        event.preventDefault()
        void act(panel === "Join room" ? "join" : "create")
      }}>
        <label>Display name<input required autoComplete="nickname" maxLength={24} value={name} placeholder="Choose your name" onChange={e => setName(e.target.value)}/>
          <small>Shown to everyone in the room. Guests welcome.</small>
        </label>
        {panel === "Join room" && <label>Room code<input required minLength={4} maxLength={4} autoCapitalize="characters" placeholder="ABCD" value={code} onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))}/></label>}
        <button className="btn primary" disabled={busy || !name.trim() || (panel === "Join room" && code.length !== 4)}>{panel}</button>
      </form>}
      {panel === "Leave game?" && <>
        <p>You’ll lose your progress in this round.</p>
        <button className="btn primary" onClick={leave}>Leave game</button>
      </>}
      {error && <p role="alert">{error}</p>}
    </Dialog>}
    {!panel && error && <div role="alert" className="toast">{error}</div>}
  </main>
}
