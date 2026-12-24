// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { type Line, Windows } from './windows'

const STEPS = 60
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
function diced(seed: number) {
  let state = seed
  return (below: number) => (state = (state * 48_271) % 2_147_483_647) % below
}
class Room {
  readonly lines = new Map<Line, { frozen: boolean }>()
  constructor(private readonly below: (most: number) => number) {}
  line(): Line {
    const own: Line = {
      onmessage: null,
      postMessage: (message) => {
        if (!this.lines.has(own)) return
        for (const [other, at] of this.lines) {
          if (other === own || at.frozen) continue
          for (let times = this.below(3); times > 0; times -= 1)
            setTimeout(() => {
              if (!at.frozen && this.lines.has(other)) other.onmessage?.({ data: message } as MessageEvent)
            }, this.below(400))
        }
      },
    }
    this.lines.set(own, { frozen: false })
    return own
  }
}
interface Store {
  version: number
  rows: Record<string, number>
}
class Shown {
  rows: Record<string, number> = {}
  private readonly line: Line
  private readonly windows: Windows
  readonly look: () => Promise<void>
  readonly stop: () => void
  constructor(
    private readonly room: Room,
    private readonly store: Store,
    private readonly below: (most: number) => number,
  ) {
    this.line = room.line()
    this.windows = new Windows(
      () => this.line,
      () => undefined,
    )
    const version = async () => {
      await wait(below(30))
      return store.version
    }
    const { look, stop } = this.windows.follow('todos', version, async () => {
      await wait(below(30))
      if (below(12) === 0) throw new Error('the disk did not answer')
      const rows = { ...store.rows }
      await wait(below(30))
      this.rows = rows
    })
    this.look = look
    this.stop = stop
  }
  write(value: number, dies: boolean): void {
    this.store.rows = { ...this.store.rows, [`row ${String(this.below(4))}`]: value }
    this.store.version += 1
    if (dies) this.room.lines.delete(this.line)
    this.windows.ring('todos')
  }
  freeze(frozen: boolean): void {
    this.room.lines.set(this.line, { frozen })
  }
}
beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())
test('whatever bells are lost, doubled or late, and whichever window froze or died, a window that is looked at shows what the store holds', async () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const below = diced(seed)
    const room = new Room(below)
    const store: Store = { version: 0, rows: {} }
    let all = [0, 1, 2].map(() => new Shown(room, store, below))
    for (const one of all) await Promise.all([one.look().catch(() => undefined), pass(100)])
    for (let step = 1; step <= STEPS; step += 1) {
      const one = all[below(all.length)]!
      const doing = below(10)
      if (doing < 6) one.write(step, false)
      else if (doing < 7) {
        one.write(step, true)
        one.stop()
        all = [...all.filter((other) => other !== one), new Shown(room, store, below)]
      } else if (doing < 9) one.freeze(doing === 7)
      else window.dispatchEvent(new Event('focus'))
      await pass(below(200))
    }
    for (const one of all) one.freeze(false)
    for (let looks = 0; looks < 20; looks += 1) {
      window.dispatchEvent(new Event('focus'))
      await pass(500)
    }
    for (const one of all) expect(one.rows, `seed ${String(seed)}`).toEqual(store.rows)
    for (const one of all) one.stop()
  }
})
