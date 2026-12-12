import Link from "next/link"
import { useEffect, useState } from "react"
import { Icon } from "./art"

export function AccountButton() {
  const [profile, setProfile] = useState<{ name: string } | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    async function checkSession() {
      try {
        const response = await fetch("/api/auth?session=1", { signal: controller.signal })
        const data: { profile: { name: string } | null } | { error: string } = await response.json()
        if ("error" in data) throw new Error(data.error)
        setProfile(data.profile)
      } catch (error) {
        if (!controller.signal.aborted) console.warn("Couldn’t check your session.", error)
      }
    }
    void checkSession()
    return () => controller.abort()
  }, [])

  return <Link className="utility account" href="/profile"
    title={profile ? `${profile.name} · Lifetime stats and friends` : "Sign in with Google"}>
    {profile ? <><span className="avatar">{Array.from(profile.name)[0]}</span>Profile</> : <><Icon name="person"/>Sign in</>}
  </Link>
}
