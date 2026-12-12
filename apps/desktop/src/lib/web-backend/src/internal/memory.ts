import type { InternalBytes, InternalWorld, Piece } from './folder'

const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
function words(bytes: Uint8Array): string | null {
  try {
    return strict.decode(bytes)
  } catch {
    return null
  }
}
export class MemoryBytes implements InternalBytes {
  readonly texts = new Map<string, string>()
  readonly blobs = new Map<string, Uint8Array>()
  readonly slots: (string | null)[] = [null, null]
  readonly locked = new Set<number>()
  writes = 0
  failSlots = false
  readText(key: string) {
    const blob = this.blobs.get(key)
    const text = this.texts.get(key) ?? (blob ? words(blob) : null)
    return Promise.resolve(text?.replace(/^\uFEFF/, '') ?? null)
  }
  writeText(key: string, text: string) {
    this.writes += 1
    this.blobs.delete(key)
    this.texts.set(key, text)
    return Promise.resolve()
  }
  read(key: string, { start = 0, most = Infinity }: Piece = {}) {
    const text = this.texts.get(key)
    const whole = this.blobs.get(key) ?? (text === undefined ? null : new TextEncoder().encode(text))
    return Promise.resolve(whole?.subarray(start, start + most) ?? null)
  }
  write(key: string, bytes: Uint8Array) {
    this.writes += 1
    this.texts.delete(key)
    this.blobs.set(key, bytes)
    return Promise.resolve()
  }
  remove(key: string) {
    this.texts.delete(key)
    this.blobs.delete(key)
    return Promise.resolve()
  }
  slot(at: 0 | 1) {
    if (this.locked.has(at)) return Promise.reject(new Error('the file is in use'))
    const text = this.slots[at]
    return Promise.resolve(text == null ? null : new TextEncoder().encode(text))
  }
  writeSlot(at: 0 | 1, text: string) {
    this.slots[at] = null
    if (this.failSlots) return Promise.reject(new Error('the disk is full'))
    this.slots[at] = text
    return Promise.resolve()
  }
  where(key: string) {
    return `/spaces/.orden/one/entries/${key}`
  }
}
export function sharedWindows(late = false) {
  let lock: Promise<unknown> = Promise.resolve()
  let newest = 0
  const listeners = new Set<(message: unknown) => void>()
  const waiting: (() => void)[] = []
  let keys = 0
  let clock = 1000
  return {
    world(): Partial<InternalWorld> {
      return {
        now: () => (clock += 1),
        key: () => `k${String((keys += 1))}`,
        exclusive<T>(
          _name: string,
          then: (turn: { write<W>(work: () => Promise<W>): Promise<W> }) => Promise<T>,
        ): Promise<T> {
          const run = () => then({ write: (work) => work() })
          const turn = lock.then(run, run)
          lock = turn.catch(() => undefined)
          return turn
        },
        newest: {
          read: () => newest,
          write: (gen) => {
            newest = Math.max(newest, gen)
          },
        },
        channel(_name, heard) {
          const own = (message: unknown) => {
            heard(message)
          }
          listeners.add(own)
          return {
            post(message) {
              for (const one of listeners) {
                if (one === own) continue
                waiting.push(() => {
                  one(message)
                })
                if (!late) waiting.shift()?.()
              }
            },
            close() {
              listeners.delete(own)
            },
          }
        },
      }
    },
    settled() {
      for (const delivery of waiting.splice(0)) delivery()
      return Promise.resolve()
    },
  }
}
