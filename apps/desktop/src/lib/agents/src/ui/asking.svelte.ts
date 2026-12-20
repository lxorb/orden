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
const EXPIRES = 24 * 60 * 60_000
class Asking {
  waiting = $state.raw<ReaderAsk[]>([])
  private readonly answered = new Map<string, Answered>()
  private readonly hearing = new Map<string, ((said: Answered) => void)[]>()
  private readonly owners = new Map<string, ReaderAsk>()
  private readonly askedOf = new Set<(one: ReaderAsk) => void>()
  private readonly goneOf = new Set<(id: string) => void>()
  constructor() {
    windows.hear('reader-asked', ({ from, ask }) => this.add({ ...(ask as ReaderAsk), from }))
    windows.hear('reader-gone', ({ id }) => this.remove(id))
    windows.hear('reader-answer', ({ id, answer }) => {
      if (this.owners.has(String(id))) this.answer(String(id), typeof answer === 'string' ? answer : null)
    })
    windows.hear('reader-asked?', () => {
      for (const ask of this.waiting) if (this.owners.has(ask.id)) windows.say('reader-asked', { ask })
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
    this.owners.set(one.id, one)
    setTimeout(() => this.expire(one.id), EXPIRES)
    windows.say('reader-asked', { ask: one })
    this.add(one)
    return one
  }
  private expire(id: string): void {
    this.answer(id, null)
    this.owners.delete(id)
    this.answered.delete(id)
  }
  of(agent: string): ReaderAsk[] {
    return this.waiting.filter((one) => one.agent === agent)
  }
  knows(agent: string, id: string, thread?: string): boolean {
    const owner = this.owners.get(id)
    return owner?.agent === agent && owner.thread === thread
  }
  answer(id: string, answer: string | null): void {
    if (!this.waiting.some((one) => one.id === id)) return
    if (!this.owners.has(id)) {
      windows.say('reader-answer', { id, answer })
      this.remove(id)
      return
    }
    const said = { answer }
    const waiting = this.hearing.get(id)
    this.hearing.delete(id)
    if (waiting?.length) for (const heard of waiting) heard(said)
    else this.answered.set(id, said)
    windows.say('reader-gone', { id })
    this.remove(id)
    unshow(`ask-${id}`)
  }
  heard(id: string, patience: number, signal?: AbortSignal): Promise<Answered | null> {
    const kept = this.answered.get(id)
    if (kept) {
      this.answered.delete(id)
      this.owners.delete(id)
      return Promise.resolve(kept)
    }
    return new Promise((settle) => {
      const heard = (said: Answered) => {
        clearTimeout(over)
        signal?.removeEventListener('abort', unheard)
        this.owners.delete(id)
        settle(said)
      }
      const unheard = () => {
        clearTimeout(over)
        const left = (this.hearing.get(id) ?? []).filter((one) => one !== heard)
        if (left.length) this.hearing.set(id, left)
        else this.hearing.delete(id)
        settle(null)
      }
      const over = setTimeout(unheard, patience)
      signal?.addEventListener('abort', unheard, { once: true })
      const gathered = this.hearing.get(id)
      if (gathered) gathered.push(heard)
      else this.hearing.set(id, [heard])
    })
  }
  forget(agent: string): void {
    for (const one of this.of(agent)) this.answer(one.id, null)
  }
  keepOnly(agents: ReadonlySet<string>): void {
    for (const [id, one] of this.owners) {
      if (one.thread || agents.has(one.agent)) continue
      if (this.waiting.some((other) => other.id === id)) this.answer(id, null)
      else if (!this.hearing.has(id)) {
        this.owners.delete(id)
        this.answered.delete(id)
      }
    }
  }
}
export const asking = new Asking()
