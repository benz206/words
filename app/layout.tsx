import type { ReactNode } from "react"
import "./globals.css"

export const metadata = {
  title: "WordBuzz",
  description: "Trace words across the board in 90 seconds. Play solo or start a room with friends.",
}

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>
}
