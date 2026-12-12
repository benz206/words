"use client"

import { useEffect, useRef, useSyncExternalStore } from "react"

const traceNotes = [62, 64, 67, 69, 71, 74, 76, 79]
const bassNotes = [43, 40, 48, 50]
const melody = [
  [67, 71, 74, 69], [64, 67, 71, 74],
  [67, 72, 76, 71], [69, 74, 76, 69],
]

function subscribePreferences(update: () => void) {
  window.addEventListener("storage", update)
  window.addEventListener("wordbuzz-audio", update)
  return () => {
    window.removeEventListener("storage", update)
    window.removeEventListener("wordbuzz-audio", update)
  }
}

function usePreference(key: string, initial: boolean) {
  function read() {
    const value = localStorage.getItem(key)
    return value === null ? initial : value === "on"
  }
  const enabled = useSyncExternalStore(subscribePreferences, read, () => initial)
  function toggle() {
    localStorage.setItem(key, read() ? "off" : "on")
    window.dispatchEvent(new Event("wordbuzz-audio"))
  }
  return { enabled, toggle }
}

function pluck(ctx: AudioContext, output: AudioNode, at: number, note: number, volume: number, duration: number) {
  const frequency = 440 * 2 ** ((note - 69) / 12)
  function partial(ratio: number, amplitude: number, decay: number, type: OscillatorType) {
    const source = ctx.createOscillator()
    const envelope = ctx.createGain()
    source.type = type
    source.frequency.value = frequency * ratio
    envelope.gain.setValueAtTime(0, at)
    envelope.gain.linearRampToValueAtTime(amplitude, at + 0.006)
    envelope.gain.exponentialRampToValueAtTime(0.00003, at + decay)
    envelope.gain.linearRampToValueAtTime(0, at + decay + 0.01)
    source.connect(envelope).connect(output)
    source.start(at)
    source.stop(at + decay + 0.01)
  }
  partial(1, volume, duration, "triangle")
  partial(2.72, volume * 0.34, duration * 0.32, "sine")
}

export function useGameAudio(playing: boolean) {
  const sound = usePreference("sound", true)
  const music = usePreference("music", false)
  const context = useRef<AudioContext | null>(null)

  function unlock() {
    if (document.hidden || !window.AudioContext) return null
    const ctx = context.current ??= new AudioContext({ latencyHint: "interactive" })
    if (ctx.state !== "running") void ctx.resume()
    return ctx
  }

  useEffect(() => {
    function syncVisibility() {
      const ctx = context.current
      if (!ctx) return
      if (document.hidden) void ctx.suspend()
      else void ctx.resume()
    }
    document.addEventListener("visibilitychange", syncVisibility)
    return () => {
      document.removeEventListener("visibilitychange", syncVisibility)
      if (context.current) void context.current.close()
      context.current = null
    }
  }, [])

  useEffect(() => {
    if (!playing || !music.enabled) return
    let bus: GainNode | undefined
    let timer: number | undefined
    let beat = 0
    let next = 0
    function schedule() {
      const ctx = context.current
      if (!ctx || ctx.state !== "running") return
      if (!bus) {
        bus = ctx.createGain()
        bus.connect(ctx.destination)
      }
      next = Math.max(next, ctx.currentTime)
      while (next < ctx.currentTime + 0.15) {
        const bar = Math.floor(beat / 8)
        const step = beat % 8
        if (step === 0) pluck(ctx, bus, next, bassNotes[bar], 0.036, 1.65)
        const accent = [0, 3, 5, 7].indexOf(step)
        if (accent >= 0) pluck(ctx, bus, next, melody[bar][accent], 0.019, 0.88)
        beat = (beat + 1) % 32
        next += 0.39
      }
    }
    function stop() {
      window.clearInterval(timer)
      bus?.disconnect()
      bus = undefined
    }
    function sync() {
      stop()
      if (document.hidden) return
      schedule()
      timer = window.setInterval(schedule, 100)
    }
    sync()
    document.addEventListener("visibilitychange", sync)
    return () => {
      document.removeEventListener("visibilitychange", sync)
      stop()
    }
  }, [playing, music.enabled])

  function tick(step: number) {
    const ctx = unlock()
    if (!sound.enabled || !ctx) return
    const note = traceNotes[(Math.max(1, step) - 1) % traceNotes.length]
    pluck(ctx, ctx.destination, ctx.currentTime, note, 0.068, 0.115)
  }

  function score(length: number) {
    const ctx = unlock()
    if (!sound.enabled || !ctx) return
    const notes = [67, 74]
    if (length >= 5) notes.splice(1, 0, 71)
    if (length >= 7) notes.push(79)
    if (length >= 9) notes.push(83)
    const now = ctx.currentTime
    notes.forEach((note, index) => {
      pluck(ctx, ctx.destination, now + index * 0.067, note, 0.078, 0.33)
    })
  }

  function miss() {
    const ctx = unlock()
    if (sound.enabled && ctx) pluck(ctx, ctx.destination, ctx.currentTime, 43, 0.055, 0.095)
  }

  return {
    sound: sound.enabled, music: music.enabled, unlock, tick, score, miss,
    toggleSound() { unlock(); sound.toggle() },
    toggleMusic() { unlock(); music.toggle() },
  }
}
