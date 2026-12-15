import { useEffect, useRef, useState } from "react"

const pieceCount = 140
const seconds = 3
const fadeSeconds = 0.5
const drag = 2.5

function burst(width: number, height: number, colors: string[]) {
  return Array.from({ length: pieceCount }, (_, i) => {
    const angle = Math.random() * Math.PI * 2
    const reach = Math.sqrt(Math.random())
    return {
      color: colors[i % colors.length],
      spreadX: Math.cos(angle) * reach * width * 0.6,
      spreadY: Math.sin(angle) * reach * height * 0.45,
      fall: height * (0.35 + Math.random() * 0.25),
      size: 7 + Math.random() * 6,
      angle,
      spin: (Math.random() - 0.5) * 10,
      flip: 4 + Math.random() * 8,
    }
  })
}

export function Confetti() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [still] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches)

  useEffect(() => {
    const element = canvas.current
    const context = element?.getContext("2d")
    if (!element || !context) return
    const width = element.clientWidth
    const height = element.clientHeight
    const ratio = Math.min(2, window.devicePixelRatio)
    element.width = width * ratio
    element.height = height * ratio
    const styles = getComputedStyle(element)
    const skin = ["--accent", "--base", "--selected", "--link"].map(name => styles.getPropertyValue(name))
    const pieces = burst(width, height, [...skin, "#ffd34e"])
    let started: number | undefined
    let frame = requestAnimationFrame(animate)

    function animate(now: number) {
      if (!context) return
      started ??= now
      const elapsed = (now - started) / 1000
      context.setTransform(ratio, 0, 0, ratio, 0, 0)
      context.clearRect(0, 0, width, height)
      if (elapsed >= seconds) return
      const spread = 1 - Math.exp(-drag * elapsed)
      context.globalAlpha = Math.min(1, (seconds - elapsed) / fadeSeconds)
      for (const piece of pieces) {
        const x = width / 2 + piece.spreadX * spread
        const y = height * 0.4 + piece.spreadY * spread + piece.fall * (elapsed - spread / drag)
        context.setTransform(ratio, 0, 0, ratio, x * ratio, y * ratio)
        context.rotate(piece.angle + piece.spin * elapsed)
        context.scale(1, Math.cos(piece.flip * elapsed))
        context.fillStyle = piece.color
        context.fillRect(-piece.size / 2, -piece.size * 0.3, piece.size, piece.size * 0.6)
      }
      frame = requestAnimationFrame(animate)
    }

    return () => cancelAnimationFrame(frame)
  }, [])

  if (still) return null
  return <canvas ref={canvas} className="confetti" aria-hidden="true"/>
}
