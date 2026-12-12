"use client"

import Script from "next/script"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import Link from "next/link"
import { Icon } from "../art"
import { Friends } from "./friends"
import "./profile.css"

type Profile = { name: string; points: number; words: number; rounds: number; wins: number }
type Account =
  | { clientId: null; profile: null }
  | { clientId: string; nonce: string; profile: null }
  | { clientId: string; profile: Profile }

declare global {
  interface Window {
    google?: { accounts: { id: {
      initialize(options: { client_id: string; nonce: string; callback: (result: { credential: string }) => void }): void
      renderButton(container: HTMLElement, options: { type: "standard"; shape: "pill" }): void
    } } }
  }
}

export default function ProfilePage() {
  const [skin, setSkin] = useState("Lilac")
  const [account, setAccount] = useState<Account>()
  const [error, setError] = useState("")
  const button = useRef<HTMLDivElement>(null)

  async function update(method: "GET" | "POST" | "DELETE", credential?: string) {
    try {
      const response = await fetch("/api/auth", {
        method,
        headers: { "Content-Type": "application/json" },
        body: credential ? JSON.stringify({ credential }) : undefined,
      })
      const data: Account | { error: string } = await response.json()
      if ("error" in data) {
        setError(data.error)
        return
      }
      if (method === "DELETE") {
        localStorage.removeItem("name")
        localStorage.setItem("signout", String(Date.now()))
        window.location.replace("/")
        return
      }
      if (data.profile && !localStorage.getItem("name")) localStorage.setItem("name", data.profile.name)
      setAccount(data)
    } catch {
      setError("Can’t reach your profile. Refresh to try again.")
    }
  }

  const load = useEffectEvent(() => {
    setSkin(localStorage.getItem("skin") ?? "Lilac")
    void update("GET")
  })
  useEffect(() => {
    const frame = requestAnimationFrame(() => load())
    return () => cancelAnimationFrame(frame)
  }, [])

  function content() {
    if (error) return <p role="alert">{error}</p>
    if (!account) return <p role="status">Loading profile…</p>
    if (!account.clientId) return <p>Google sign-in isn’t configured. You can still play as a guest.</p>
    if (account.profile) {
      const { name, points, words, rounds, wins } = account.profile
      return <div className="profile-layout">
        <section className="panel identity">
          <div className="profile-name"><span className="avatar">{Array.from(name)[0]}</span><bdi className="truncate">{name}</bdi></div>
          <h2>Lifetime stats</h2>
          <div className="profile-stats">
            <p><strong>{points.toLocaleString("en-US")}</strong>Points</p>
            <p><strong>{words.toLocaleString("en-US")}</strong>Words found</p>
            <p><strong>{rounds.toLocaleString("en-US")}</strong>Rounds finished</p>
            <p><strong>{wins.toLocaleString("en-US")}</strong>Multiplayer wins</p>
          </div>
        </section>
        <Friends/>
      </div>
    }
    return <section className="panel sign-in">
      <h2>Sign in to WordBuzz</h2>
      <p>Sign in with Google to add friends and save your lifetime points, words, rounds, and wins.</p>
      <div className="flex justify-center" ref={button}/>
      <Script src="https://accounts.google.com/gsi/client"
        onError={() => setError("Google sign-in couldn’t load.")}
        onReady={() => {
          const google = window.google?.accounts.id
          if (!button.current || !google) return
          google.initialize({
            client_id: account.clientId,
            nonce: account.nonce,
            callback: ({ credential }) => void update("POST", credential),
          })
          google.renderButton(button.current, { type: "standard", shape: "pill" })
        }}/>
    </section>
  }

  return <main className="profile-page" data-skin={skin}>
    <header className="flex items-center justify-between">
      <Link className="utility" href="/"><Icon name="back"/>Home</Link>
      {account?.profile && <button className="utility" onClick={() => void update("DELETE")}>Sign out</button>}
    </header>
    <div className="stage">{content()}</div>
  </main>
}
