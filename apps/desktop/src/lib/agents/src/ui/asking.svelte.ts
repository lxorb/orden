import { identifier, windows } from '../../../platform/src/api'
import { unshow } from '../../../notify/src/api'

export interface ReaderAsk {
  id: string
  agent: string
  thread?: string
  from?: unknown
  kind: 'choice' | 'text'
  message: string
  choices: string[]
  placeholder: string | null
}
interface Answered {
  answer: string | null
}
type Hearing = (said: Answered) => void
type Asked = { ask: ReaderAsk } & ({ state: 'open'; hearing: Set<Hearing> } | { state: 'answered'; said: Answered })
const EXPIRES = 24 * 60 * 60_000
class Asking {
  waiting = $state.raw<ReaderAsk[]>([])
  private readonly own = new Map<string, Asked>()
  private readonly askedOf = new Set<(one: ReaderAsk) => void>()
  private readonly goneOf = new Set<(id: string) => void>()
  constructor() {
    windows.hear('reader-asked', ({ from, ask }) => this.add({ ...(ask as ReaderAsk), from }))
    windows.hear('reader-gone', ({ id }) => this.remove(id))
    windows.hear('reader-answer', ({ id, answer }) => {
      if (this.own.has(String(id))) this.answer(String(id), typeof answer === 'string' ? answer : null)
    })
    windows.hear('reader-asked?', () => {
      for (const ask of this.waiting) if (this.own.has(ask.id)) windows.say('reader-asked', { ask })
    })
    windows.hear('bye', ({ from }) => {
      for (const one of this.waiting) if (one.from === from) this.remove(one.id)
    })
    windows.say('reader-asked?')
  }
  private add(one: ReaderAsk): void {
    if (this.waiting.some((other) => other.id === one.id)) return
    this.waiting = [...this.waiting, one]
    for (const asked of [...this.askedOf]) asked(one)
  }
  private remove(id: unknown): void {
    this.waiting = this.waiting.filter((one) => one.id !== id)
    for (const gone of [...this.goneOf]) gone(String(id))
  }
  onAsked(asked: (one: ReaderAsk) => void): () => void {
    this.askedOf.add(asked)
    return () => this.askedOf.delete(asked)
  }
  gone(id: string, signal: AbortSignal): Promise<void> {
    return new Promise((settle) => {
      const left = (which: string) => {
        if (which === id) over()
      }
      const over = () => {
        this.goneOf.delete(left)
        signal.removeEventListener('abort', over)
        settle()
      }
      this.goneOf.add(left)
      signal.addEventListener('abort', over, { once: true })
      if (signal.aborted || !this.waiting.some((one) => one.id === id)) over()
    })
  }
  ask(question: Omit<ReaderAsk, 'id'>): ReaderAsk {
    const one = { ...question, id: `ask_${identifier()}` }
    this.own.set(one.id, { ask: one, state: 'open', hearing: new Set() })
    setTimeout(() => this.expire(one.id), EXPIRES)
    windows.say('reader-asked', { ask: one })
    this.add(one)
    return one
  }
  private expire(id: string): void {
    this.answer(id, null)
    this.own.delete(id)
  }
  of(agent: string): ReaderAsk[] {
    return this.waiting.filter((one) => one.agent === agent)
  }
  knows(agent: string, id: string, thread?: string): boolean {
    const owner = this.own.get(id)?.ask
    return owner?.agent === agent && owner.thread === thread
  }
  answer(id: string, answer: string | null): void {
    if (!this.waiting.some((one) => one.id === id)) return
    const one = this.own.get(id)
    if (one?.state !== 'open') {
      windows.say('reader-answer', { id, answer })
      this.remove(id)
      return
    }
    const said = { answer }
    if (one.hearing.size) this.own.delete(id)
    else this.own.set(id, { ask: one.ask, state: 'answered', said })
    for (const heard of one.hearing) heard(said)
    windows.say('reader-gone', { id })
    this.remove(id)
    unshow(`ask-${id}`)
  }
  heard(id: string, patience: number, signal?: AbortSignal): Promise<Answered | null> {
    const one = this.own.get(id)
    if (!one) return Promise.resolve(null)
    if (one.state === 'answered') {
      this.own.delete(id)
      return Promise.resolve(one.said)
    }
    return new Promise((settle) => {
      const heard = (said: Answered | null) => {
        clearTimeout(over)
        signal?.removeEventListener('abort', unheard)
        one.hearing.delete(heard)
        settle(said)
      }
      const unheard = () => heard(null)
      const over = setTimeout(unheard, patience)
      signal?.addEventListener('abort', unheard, { once: true })
      one.hearing.add(heard)
      if (signal?.aborted) heard(null)
    })
  }
  forget(agent: string): void {
    for (const one of this.of(agent)) this.answer(one.id, null)
  }
  keepOnly(agents: ReadonlySet<string>): void {
    for (const [id, { ask, state }] of this.own) {
      if (ask.thread || agents.has(ask.agent)) continue
      if (state === 'open') this.answer(id, null)
      else this.own.delete(id)
    }
  }
}
export const asking = new Asking()
