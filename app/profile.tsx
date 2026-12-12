import Script from "next/script"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import { Icon } from "./art"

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

export function AccountButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  useEffect(() => {
    if (open) return
    const controller = new AbortController()
    async function checkSession() {
      try {
        const response = await fetch("/api/auth?session=1", { signal: controller.signal })
        const data: { profile: Profile | null } | { error: string } = await response.json()
        if ("error" in data) throw new Error(data.error)
        setProfile(data.profile)
      } catch (error) {
        if (!controller.signal.aborted) console.warn("Couldn’t check your session.", error)
      }
    }
    void checkSession()
    return () => controller.abort()
  }, [open])

  return <button className="utility account" onClick={onClick} aria-haspopup="dialog"
    title={profile ? `${profile.name} · Lifetime stats` : "Sign in with Google"}>
    {profile ? <><span className="avatar">{Array.from(profile.name)[0]}</span>Profile</> : <><Icon name="person"/>Sign in</>}
  </button>
}

export function ProfilePanel({ onName }: { onName: (name: string) => void }) {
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
        onName("")
        return update("GET")
      }
      if (data.profile) onName(data.profile.name)
      setAccount(data)
    } catch {
      setError("Can’t reach your profile. Close this panel and try again.")
    }
  }

  const load = useEffectEvent(() => update("GET"))
  useEffect(() => { void load() }, [])

  if (error) return <p role="alert">{error}</p>
  if (!account) return <p>Loading profile…</p>
  if (!account.clientId) return <p>Google sign-in isn’t configured. You can still play as a guest.</p>
  if (account.profile) {
    const { name, points, words, rounds, wins } = account.profile
    return <>
      <div className="profile-name"><span className="avatar">{Array.from(name)[0]}</span><bdi className="truncate">{name}</bdi></div>
      <div className="profile-stats">
        <p><strong>{points.toLocaleString("en-US")}</strong>Points</p>
        <p><strong>{words.toLocaleString("en-US")}</strong>Words found</p>
        <p><strong>{rounds.toLocaleString("en-US")}</strong>Rounds finished</p>
        <p><strong>{wins.toLocaleString("en-US")}</strong>Multiplayer wins</p>
      </div>
      <button className="btn" onClick={() => void update("DELETE")}>Sign out</button>
    </>
  }

  return <>
    <p>Sign in with Google to save your lifetime points, words, rounds, and multiplayer wins across devices.</p>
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
  </>
}
