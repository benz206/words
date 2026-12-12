import { useEffect, useEffectEvent, useState } from "react"
import { Icon } from "../art"

type Person = { code: string; name: string }
type List = "friends" | "incoming" | "outgoing"
type Contacts = { code: string } & Record<List, Person[]>
type Action = "request" | "accept" | "decline" | "cancel" | "remove"
const tabs = [
  { id: "friends", label: "Friends", empty: "Share your code or add a friend to get started." },
  { id: "incoming", label: "Requests", empty: "No new friend requests." },
  { id: "outgoing", label: "Sent", empty: "No pending requests." },
] satisfies { id: List; label: string; empty: string }[]

export function Friends() {
  const [contacts, setContacts] = useState<Contacts>()
  const [tab, setTab] = useState(tabs[0])
  const [page, setPage] = useState(0)
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [removing, setRemoving] = useState("")

  function select(next: typeof tab) {
    setTab(next)
    setPage(0)
    setRemoving("")
    setError("")
    setNotice("")
  }

  async function update(action?: Action, target?: string) {
    setBusy(true)
    setError("")
    setNotice("")
    setRemoving("")
    try {
      const response = await fetch("/api/friends", action ? {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, code: target }),
      } : undefined)
      const data: Contacts | { error: string } = await response.json()
      if ("error" in data) {
        setError(data.error)
        return
      }
      setContacts(data)
      if (action === "request") {
        setCode("")
        select(tabs[2])
        setNotice("Request sent")
      }
      if (action === "accept") {
        select(tabs[0])
        setNotice("Friend added")
      }
    } catch {
      setError("Can’t reach friends. Refresh to check your list.")
    } finally {
      setBusy(false)
    }
  }

  const load = useEffectEvent(() => update())
  useEffect(() => {
    const frame = requestAnimationFrame(() => void load())
    return () => cancelAnimationFrame(frame)
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(""), 2400)
    return () => clearTimeout(timer)
  }, [notice])

  async function copy(value: string) {
    setError("")
    try {
      await navigator.clipboard.writeText(value)
      setNotice("Code copied")
    } catch {
      setError("Select your code to copy it manually.")
    }
  }

  const people = contacts?.[tab.id] ?? []
  const pages = Math.ceil(people.length / 3)
  const current = Math.min(page, Math.max(0, pages - 1))
  return <section className="panel friends">
    <div className="friends-heading">
      <h2>Friends</h2>
      <button type="button" disabled={busy} aria-label="Refresh friends" title="Refresh friends" onClick={() => void update()}><Icon name="refresh"/></button>
    </div>
    {contacts && <>
      <div className="friend-code">
        Your code
        <button title="Copy friend code" onClick={() => void copy(contacts.code)}><span>{contacts.code}</span><Icon name="copy"/></button>
      </div>
      <form onSubmit={event => {
        event.preventDefault()
        if (!busy && code.length === 10) void update("request", code)
      }}>
        <input aria-label="Friend code" placeholder="Friend code" autoComplete="off" autoCapitalize="characters" value={code}
          onChange={event => setCode(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10))}/>
        <button className="btn primary" disabled={busy || code.length !== 10}>Add friend</button>
      </form>
      <div className="friend-tabs">
        {tabs.map(item => <button key={item.id} type="button" aria-pressed={tab.id === item.id}
          onClick={() => select(item)}>{item.label} {contacts[item.id].length}</button>)}
      </div>
      <ul className="friend-list" aria-label={tab.label}>
        {people.length === 0 && <li className="empty">{tab.empty}</li>}
        {people.slice(current * 3, current * 3 + 3).map(person => <li key={person.code}>
          <span className="avatar">{Array.from(person.name)[0]}</span>
          <bdi className="truncate" title={person.name + " · " + person.code}>{person.name}</bdi>
          <small title={person.code}>#{person.code.slice(-4)}</small>
          {tab.id === "incoming" && <>
            <button disabled={busy} onClick={() => void update("accept", person.code)}>Accept</button>
            <button disabled={busy} onClick={() => void update("decline", person.code)}>Decline</button>
          </>}
          {tab.id === "outgoing" && <button disabled={busy} onClick={() => void update("cancel", person.code)}>Cancel</button>}
          {tab.id === "friends" && (removing === person.code ? <>
            <button onClick={() => void update("remove", person.code)}>Confirm</button>
            <button onClick={() => setRemoving("")}>Keep</button>
          </> : <button disabled={busy} onClick={() => setRemoving(person.code)}>Remove</button>)}
        </li>)}
      </ul>
    </>}
    <div className="friends-footer">
      {error && <span role="alert">{error}</span>}
      {!error && <span role="status">{busy ? "Updating…" : notice || "Requests show your Google name."}</span>}
      {pages > 1 && <div>
        <button aria-label="Previous page" disabled={!current} onClick={() => setPage(current - 1)}><Icon name="left"/></button>
        {current + 1} / {pages}
        <button aria-label="Next page" disabled={current + 1 === pages} onClick={() => setPage(current + 1)}><Icon name="right"/></button>
      </div>}
    </div>
  </section>
}
