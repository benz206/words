import Script from "next/script"
import { useEffect, useEffectEvent, useRef, useState } from "react"

type Profile = { name: string; points: number; words: number }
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
  if (account.profile) return <>
    <h3 className="break-words text-2xl font-black">{account.profile.name}</h3>
    <div className="profile-stats">
      <p><strong>{account.profile.points.toLocaleString("en-US")}</strong>Total points</p>
      <p><strong>{account.profile.words.toLocaleString("en-US")}</strong>Words found</p>
    </div>
    <button className="btn" onClick={() => void update("DELETE")}>Sign out</button>
  </>

  return <>
    <p>Sign in to save your points and word count across solo and multiplayer games.</p>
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
