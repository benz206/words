import { useEffect, useState } from "react"
import { maxPlayers, rulesets, type RoomListing } from "./game"
import type { BookListing } from "./wordbook"

function TimeLeft({ endsAt, duration }: { endsAt: number; duration: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  const seconds = Math.min(duration, Math.max(0, Math.ceil((endsAt - now) / 1000)))
  return <>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")} left</>
}

function RoomDetails({ room }: { room: RoomListing | BookListing }) {
  const open = room.game === "book" ? !room.playing : room.endsAt === null
  return <>
    <strong>{room.game === "book" ? "WordBook" : `${room.size} × ${room.size} · ${room.duration} sec`}</strong>
    <small>{room.players}/{maxPlayers} players{room.game !== "book" && room.rules !== "race" && ` · ${rulesets[room.rules].name}`}</small>
    <span data-waiting={open}>
      {open && "Waiting"}
      {room.game === "book" && room.playing && "In a match"}
      {room.game !== "book" && room.endsAt !== null && <TimeLeft endsAt={room.endsAt} duration={room.duration}/>}
    </span>
  </>
}

export function PublicRooms({ game, busy, join, create }: {
  game?: "book"
  busy: boolean
  join: (code: string) => void
  create: () => void
}) {
  const [rooms, setRooms] = useState<(RoomListing | BookListing)[]>()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    let running = false
    async function refresh() {
      if (running || document.hidden) return
      running = true
      try {
        const response = await fetch(game ? `/api/rooms?game=${game}` : "/api/rooms", {
          cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
        })
        if (!response.ok) throw new Error(`Public rooms answered ${response.status}`)
        const data: { rooms: (RoomListing | BookListing)[] } = await response.json()
        setRooms(data.rooms)
        setFailed(false)
      } catch (error) {
        if (controller.signal.aborted) return
        console.warn("Could not load public rooms.", error)
        setFailed(true)
      } finally {
        running = false
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 5000)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [game])

  return <>
    {failed && <p role="alert">Couldn’t load public rooms. Trying again…</p>}
    {!rooms && !failed && <p role="status">Looking for public rooms…</p>}
    {rooms?.length === 0 && !failed && <>
      <p role="status">No public rooms right now</p>
      <button type="button" className="btn primary" disabled={busy} onClick={create}>Create a public room</button>
    </>}
    {rooms && rooms.length > 0 && <ul className="room-list" aria-label="Public rooms">
      {rooms.map(room => <li key={room.code}>
        <button type="button" disabled={busy} onClick={event => {
          if (event.currentTarget.form?.reportValidity()) join(room.code)
        }}>
          <RoomDetails room={room}/>
        </button>
      </li>)}
    </ul>}
  </>
}
