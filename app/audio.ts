"use client"

import { useEffect, useRef, useSyncExternalStore } from "react"

const traceSteps = [0, 2, 4, 7, 9, 12, 14, 16]
const soundNames = ["pop", "correct", "bonus", "wrong", "tick", "buzzer", "success"] as const
type Sound = typeof soundNames[number]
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

async function loadSounds(ctx: AudioContext, buffers: Map<Sound, AudioBuffer>) {
  await Promise.all(soundNames.map(async name => {
    const response = await fetch(`/sounds/${name}.mp3`)
    if (!response.ok) throw new Error(`Couldn't load the ${name} sound: HTTP ${response.status}`)
    buffers.set(name, await ctx.decodeAudioData(await response.arrayBuffer()))
  }))
}

export function useGameAudio(playing: boolean) {
  const sound = usePreference("sound", true)
  const music = usePreference("music", false)
  const context = useRef<AudioContext | null>(null)
  const buffers = useRef(new Map<Sound, AudioBuffer>())
  const quiet = useRef(0)

  function unlock() {
    if (document.hidden || !window.AudioContext) return null
    if (!context.current) {
      context.current = new AudioContext({ latencyHint: "interactive" })
      void loadSounds(context.current, buffers.current)
    }
    const ctx = context.current
    if (ctx.state !== "running") void ctx.resume()
    return ctx
  }

  function running() {
    const ctx = context.current
    return sound.enabled && ctx?.state === "running" && !document.hidden ? ctx : null
  }

  function play(ctx: AudioContext, name: Sound, at = ctx.currentTime, rate = 1) {
    const buffer = buffers.current.get(name)
    if (!buffer) return at
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.playbackRate.value = rate
    source.connect(ctx.destination)
    source.start(at)
    return at + buffer.duration / rate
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
    const semitones = traceSteps[Math.min(Math.max(1, step), traceSteps.length) - 1]
    play(ctx, "pop", ctx.currentTime, 2 ** (semitones / 12))
  }

  function score(length: number) {
    const ctx = unlock()
    if (sound.enabled && ctx) play(ctx, length >= 6 ? "bonus" : "correct")
  }

  function miss() {
    const ctx = unlock()
    if (sound.enabled && ctx) play(ctx, "wrong")
  }

  function buzz() {
    const ctx = running()
    if (!ctx) return
    const end = ctx.currentTime + 0.42
    const voice = ctx.createOscillator()
    const flutter = ctx.createOscillator()
    const depth = ctx.createGain()
    const envelope = ctx.createGain()
    voice.type = "sawtooth"
    voice.frequency.setValueAtTime(235, ctx.currentTime)
    voice.frequency.exponentialRampToValueAtTime(130, end)
    flutter.frequency.value = 34
    depth.gain.value = 28
    envelope.gain.setValueAtTime(0.07, ctx.currentTime)
    envelope.gain.exponentialRampToValueAtTime(0.0005, end)
    flutter.connect(depth).connect(voice.frequency)
    voice.connect(envelope).connect(ctx.destination)
    for (const source of [voice, flutter]) {
      source.start()
      source.stop(end)
    }
  }

  function clock(seconds: number) {
    const ctx = running()
    if (ctx) play(ctx, "tick", ctx.currentTime, seconds <= 3 ? 1.25 : 1)
  }

  function timeUp() {
    const ctx = running()
    if (ctx) quiet.current = play(ctx, "buzzer")
  }

  function fanfare() {
    const ctx = running()
    if (ctx) play(ctx, "success", Math.max(ctx.currentTime, quiet.current))
  }

  return {
    sound: sound.enabled, music: music.enabled, unlock, tick, score, miss, buzz, clock, timeUp, fanfare,
    toggleSound() { unlock(); sound.toggle() },
    toggleMusic() { unlock(); music.toggle() },
  }
}
