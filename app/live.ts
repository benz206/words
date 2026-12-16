import type { GameView, Session } from "./game"
import type { BookView } from "./wordbook"

export type GameReply = { game: GameView | BookView; session?: Session } | { error: string; retryAfterMs?: number } | { ok: true }
export type SocketTicket = { socket: string; ticket: string }
type Frame = { id?: number; status: number; data: GameReply }

export class RoomSocket {
  private socket: WebSocket
  private nextId = 1
  private pending = new Map<number, (frame?: Frame) => void>()
  readonly initial: Promise<Frame>

  constructor(ticket: SocketTicket, update: (game: GameView | BookView) => void, disconnect: (event: CloseEvent) => void) {
    this.socket = new WebSocket(ticket.socket, ["wordbuzz", ticket.ticket])
    this.initial = this.expect(0)
    this.socket.onmessage = event => {
      let frame: Frame
      try {
        frame = JSON.parse(event.data)
      } catch {
        return this.close()
      }
      if (!frame || !Number.isInteger(frame.status) || !frame.data || typeof frame.data !== "object") return this.close()
      if (frame.id === undefined && frame.status === 200 && "game" in frame.data) update(frame.data.game)
      else if (typeof frame.id === "number") this.pending.get(frame.id)?.(frame)
      else this.close()
    }
    this.socket.onclose = event => {
      this.cancelPending()
      disconnect(event)
    }
  }

  private expect(id: number) {
    return new Promise<Frame>((resolve, reject) => {
      const timeout = setTimeout(() => this.close(), 15_000)
      this.pending.set(id, frame => {
        clearTimeout(timeout)
        this.pending.delete(id)
        if (frame) resolve(frame)
        else reject(new Error("Game connection closed"))
      })
    })
  }

  send(command: { action: string }) {
    if (this.socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error("Game connection closed"))
    const id = this.nextId++
    const reply = this.expect(id)
    try {
      this.socket.send(JSON.stringify({ ...command, id }))
    } catch {
      this.close()
    }
    return reply
  }

  private cancelPending() {
    for (const finish of this.pending.values()) finish()
  }

  close() {
    this.socket.close()
    this.cancelPending()
  }
}
