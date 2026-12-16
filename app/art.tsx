import { botLevels, type BotLevel } from "./game"

const icons = {
  bee: <><path d="M11 9.5C5.5 9 5 2.5 8.5 2.5S12.5 6 11.5 9.5m1 0C12 5 15 1.5 18 3s.5 6.5-5 6.5" fill="#fff"/><ellipse cx="11.5" cy="15" rx="8.5" ry="5.7" fill="#ffd34e"/><path d="M9.5 9.7v10.6m5-10.6v10.6M20 15h2.5"/></>,
  honey: <><path d="M12 2.5C9.5 7 5 10.7 5 15a7 7 0 0 0 14 0c0-4.3-4.5-8-7-12.5Z" fill="#ffae1a"/><path d="M8.7 15a3.3 3.3 0 0 0 3 3.3" stroke="#fff" strokeWidth="2"/></>,
  refresh: <path d="M20 9a8.5 8.5 0 1 0 0 6m0-12v6h-6"/>,
  trophy: <path d="M6 4h12v4c0 5-3 8-6 8s-6-3-6-8V4ZM6 6H2c0 5 2 7 6 7m10-7h4c0 5-2 7-6 7m-4 3v5m-4 0h8" fill="#ffd34e"/>,
  link: <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>,
  crown: <path d="M4.5 17 2 6l6 4 4-7 4 7 6-4-2.5 11Z M6 21h12" fill="#ffd34e"/>,
  music: <><path d="M9 17V6l12-3v12M9 10l12-3"/><ellipse cx="5.7" cy="18.2" rx="3.3" ry="2.5" fill="currentColor"/><ellipse cx="17.7" cy="15.5" rx="3.3" ry="2.5" fill="currentColor"/></>,
  person: <><circle cx="12" cy="7" r="4"/><path d="M4 21v-1c0-8 16-8 16 0v1Z"/></>,
  play: <path d="M6 4.75Q6 2.6 8.1 3.7L20 10.9q1.7 1.1 0 2.2L8.1 20.3Q6 21.4 6 19.25Z" fill="currentColor"/>,
  group: <><circle cx="9" cy="7" r="4" fill="currentColor"/><path d="M2 20v-1c0-7 14-7 14 0v1ZM16 4c4 0 4 6 0 6m2 4q4 1 4 6h-2" fill="currentColor"/></>,
  globe: <><circle cx="12" cy="12" r="9.5"/><path d="M2.5 12h19M12 2.5c-6 5.5-6 13.5 0 19 6-5.5 6-13.5 0-19Z"/></>,
  join: <path d="M13 3h6q2 0 2 2v14q0 2-2 2h-6M3 12h12m-5-5 5 5-5 5"/>,
  palette: <><path d="M21.5 11.5c0-5-4-9-9.5-9S2.5 6.7 2.5 12a9.5 9.5 0 0 0 9.5 9.5c4 0 1-4 3.2-5.6s6.3.6 6.3-4.4Z"/><path d="M7.2 12h.1m1.6-4h.1m4.2-1h.1m3.6 3h.1" strokeWidth="3"/></>,
  sound: <><path d="M3 9h4l5-5v16l-5-5H3Z" fill="currentColor"/><path d="M16 9q3 3 0 6m3-9q6 6 0 12"/></>,
  muted: <path d="M3 9h4l5-5v16l-5-5H3Zm14 1 5 5m0-5-5 5"/>,
  help: <><circle cx="12" cy="12" r="9.5"/><path d="M9.1 9a3 3 0 1 1 4.3 2.8Q12 12.5 12 14m0 3v.1"/></>,
  close: <path d="m6 6 12 12M6 18 18 6"/>,
  check: <path d="m4 13 5 5L20 6"/>,
  left: <path d="m15 5-7 7 7 7"/>,
  right: <path d="m9 5 7 7-7 7"/>,
  back: <path d="M21 12H3m8-8-8 8 8 8"/>,
  copy: <><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 4V3H3v12h1"/></>,
  lock: <><rect x="4" y="10.5" width="16" height="11" rx="2.5" fill="currentColor"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></>,
  heart: <path d="M12 21C5 15.5 2 12.5 2 8.5 2 3 9 1.5 12 6.5 15 1.5 22 3 22 8.5c0 4-3 7-10 12.5Z" fill="#ff5d73"/>,
  bolt: <path d="M13.5 2 4 14h7l-1 8 10-12.5h-7.5Z" fill="currentColor"/>,
  time: <><circle cx="12" cy="13.5" r="8.5"/><path d="M10 2h4m-2 4V3m0 6v5l3 1"/></>,
}

export function Crown() {
  return <span className="crown" role="img" aria-label="Room leader" title="Room leader"><Icon name="crown"/></span>
}

export function Bot({ level }: { level: BotLevel }) {
  const label = `${botLevels[level].summary} bot`
  return <span className="bot" role="img" aria-label={label} title={label}><Icon name="bee"/></span>
}

export function Stuck() {
  return <span className="bot" role="img" aria-label="Stuck in honey" title="Stuck in honey"><Icon name="honey"/></span>
}

export function Wins({ count }: { count: number }) {
  const label = count === 1 ? "1 room win" : `${count} room wins`
  return <span className="wins" role="img" aria-label={label} title={label}><Icon name="trophy"/>{count}</span>
}

export function Icon({ name }: { name: keyof typeof icons }) {
  return <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>
}

