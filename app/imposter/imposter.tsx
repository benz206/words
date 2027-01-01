"use client"

import Link from "next/link"
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent } from "react"
import { flushSync } from "react-dom"
import { Icon } from "../art"
import { useGameAudio } from "../audio"
import { maxPlayers } from "../game"
import { deal, maxImposters, minPlayers, repeatedName, restore, type Round, type Saved } from "./deal"
import { categories, type Category } from "./words"

const storageKey = "imposter"
const flipMs = 420
const list = new Intl.ListFormat("en", { type: "conjunction" })

function Setup({ saved, change, start }: { saved: Saved; change: (next: Partial<Saved>) => void; start: () => void }) {
  const inputs = useRef<HTMLOListElement>(null)
  const { names } = saved
  const most = maxImposters(names.length)
  const imposters = Math.min(saved.imposters, most)
  const repeated = repeatedName(names)

  function focus(index: number) {
    inputs.current?.querySelectorAll("input")[index]?.focus()
  }
  function add() {
    flushSync(() => change({ names: [...names, ""] }))
    focus(names.length)
  }
  function next(event: KeyboardEvent, index: number) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return
    event.preventDefault()
    if (index < names.length - 1) focus(index + 1)
    else if (names[index].trim() && names.length < maxPlayers) add()
    else inputs.current?.querySelectorAll("input")[index].blur()
  }
  function toggle(category: Category) {
    const chosen = saved.categories.includes(category)
      ? saved.categories.filter(entry => entry !== category)
      : [...saved.categories, category]
    if (chosen.length) change({ categories: chosen })
  }

  return <form className="panel imposter-setup" onSubmit={event => { event.preventDefault(); if (!repeated) start() }}>
    <div className="imposter-fields">
      <div className="text-center">
        <h1>Imposter Who</h1>
        <p>Pass one phone around. Everyone gets the word except the imposter.</p>
      </div>
      <section>
        <div className="imposter-heading">
          <h2>Players · {names.length}</h2>
          {names.length < maxPlayers && <button type="button" onClick={add}>Add player</button>}
        </div>
        <ol ref={inputs} className="imposter-names">
          {names.map((name, index) => <li key={index}>
            <input aria-label={`Player ${index + 1} name`} placeholder={`Player ${index + 1}`} value={name} maxLength={16}
              autoComplete="off" autoCapitalize="words" enterKeyHint="next" onKeyDown={event => next(event, index)}
              onChange={event => change({ names: names.with(index, event.target.value) })}/>
            {names.length > minPlayers && <button type="button" aria-label={`Remove ${name.trim() || `player ${index + 1}`}`}
              onClick={() => change({ names: names.toSpliced(index, 1) })}><Icon name="close"/></button>}
          </li>)}
        </ol>
      </section>
      {most > 1 && <section className="imposter-count">
        <h2 id="imposter-count">Imposters</h2>
        <div role="group" aria-labelledby="imposter-count">
          {Array.from({ length: most }, (_, index) => index + 1).map(count => <button key={count} type="button"
            aria-pressed={imposters === count} onClick={() => change({ imposters: count })}>{count}</button>)}
        </div>
      </section>}
      <section>
        <h2 id="imposter-words">Words</h2>
        <div role="group" aria-labelledby="imposter-words" className="imposter-categories">
          {categories.map(category => <button key={category} type="button" aria-pressed={saved.categories.includes(category)}
            onClick={() => toggle(category)}>{category}</button>)}
        </div>
      </section>
    </div>
    {repeated && <p role="alert">Two players are called {repeated}.</p>}
    <button className="btn primary" disabled={!!repeated}><Icon name="play"/>Start</button>
  </form>
}

function Card({ round, flip, next }: { round: Round; flip: () => void; next: () => void }) {
  const [face, setFace] = useState<"down" | "up" | "closing">("down")
  const settled = useRef(false)
  const done = useEffectEvent(next)
  const imposter = round.imposters.includes(round.turn)
  const name = round.players[round.turn]

  // A stray double tap must not skip this card or open the next player's.
  useEffect(() => {
    settled.current = false
    const timer = window.setTimeout(() => {
      if (face === "closing") done()
      else settled.current = true
    }, flipMs)
    return () => window.clearTimeout(timer)
  }, [face])

  function tap() {
    if (!settled.current) return
    settled.current = false
    flip()
    setFace(face === "down" ? "up" : "closing")
  }

  return <section className="imposter-pass">
    <p>{round.turn + 1} of {round.players.length}</p>
    <button className="imposter-card" data-up={face === "up"} autoFocus onClick={tap}>
      <span className="imposter-flip">
        <span className="imposter-face front" aria-hidden={face !== "down"}>
          <small>Pass to</small>
          <strong>{name}</strong>
          <span>Tap to flip</span>
        </span>
        {/* Both roles share one layout and color, so a glimpse from across the table says nothing. */}
        <span className="imposter-face back" aria-live="polite">
          {face !== "down" && <>
            <small>{imposter ? "You’re the" : "The word is"}</small>
            <strong>{imposter ? "Imposter" : round.word}</strong>
            <span className="imposter-clue">{imposter ? `Hint: ${round.hint}` : `Category: ${round.category}`}</span>
            <span>Tap to hide</span>
          </>}
        </span>
      </span>
    </button>
    <p>{face === "down" ? `Only ${name} should look.` : "Hide it before you pass the phone."}</p>
  </section>
}

function Talk({ round, reveal, again, edit }: { round: Round; reveal: () => void; again: () => void; edit: () => void }) {
  const names = list.format(round.imposters.toSorted((a, b) => a - b).map(seat => round.players[seat]))
  if (!round.revealed) return <section className="panel imposter-talk">
    <div>
      <p>First clue</p>
      <h1>{round.players[round.starter]}</h1>
    </div>
    <p>Take turns giving a one-word clue, then work out who’s bluffing.</p>
    <button className="btn primary" autoFocus onClick={reveal}>Reveal {round.imposters.length > 1 ? "imposters" : "imposter"}</button>
  </section>
  return <section className="panel imposter-talk">
    <div role="status">
      <p>{round.imposters.length > 1 ? "The imposters were" : "The imposter was"}</p>
      <h1>{names}</h1>
    </div>
    <dl>
      <div><dt>Word</dt><dd>{round.word}</dd></div>
      <div><dt>Hint</dt><dd>{round.hint}</dd></div>
    </dl>
    <button className="btn primary" autoFocus onClick={again}><Icon name="refresh"/>Play again</button>
    <button className="btn" onClick={edit}>Change players</button>
  </section>
}

export function Imposter() {
  const [skin, setSkin] = useState("Lilac")
  const [saved, setSaved] = useState<Saved>()
  const audio = useGameAudio(false)
  const round = saved?.round

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setSkin(localStorage.getItem("skin") ?? "Lilac")
      setSaved(restore(localStorage.getItem(storageKey)))
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  useEffect(() => {
    if (saved) localStorage.setItem(storageKey, JSON.stringify(saved))
  }, [saved])

  function change(next: Partial<Saved>) {
    setSaved(current => current && { ...current, ...next })
  }
  function start() {
    audio.unlock()
    if (saved) setSaved(deal(saved))
  }

  return <main data-skin={skin}>
    <header className="flex items-center justify-between">
      {round
        ? <button className="utility" onClick={() => change({ round: null })}><Icon name="back"/>Setup</button>
        : <Link className="utility" href="/"><Icon name="back"/>WordBuzz</Link>}
      <button className="icon-btn" aria-label={audio.sound ? "Mute effects" : "Enable effects"} onClick={audio.toggleSound}>
        <Icon name={audio.sound ? "sound" : "muted"}/>
      </button>
    </header>
    <div className="stage">
      {saved && !round && <Setup saved={saved} change={change} start={start}/>}
      {round && round.turn < round.players.length && <Card key={`${round.word} ${round.turn}`} round={round}
        flip={() => audio.tick(1)} next={() => change({ round: { ...round, turn: round.turn + 1 } })}/>}
      {round && round.turn >= round.players.length && <Talk round={round} again={start} edit={() => change({ round: null })}
        reveal={() => { audio.fanfare(); change({ round: { ...round, revealed: true } }) }}/>}
    </div>
  </main>
}
