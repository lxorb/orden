import { identifier, windows } from '../../../platform/src/api'
import { unshow } from '../../../notify/src/api'

export interface ReaderAsk {
  id: string
  agent: string
  thread?: string
  kind: 'choice' | 'text'
  message: string
  choices: string[]
  placeholder: string | null
}
interface Answered {
  answer: string | null
}
type Asked = { ask: ReaderAsk } & (
  | { state: 'theirs'; from: unknown }
  | { state: 'open'; hearing: Set<(said: Answered) => void> }
  | { state: 'answered'; said: Answered }
)
const EXPIRES = 24 * 60 * 60_000
class Asking {
  private all = $state.raw<readonly Asked[]>([])
  readonly waiting: readonly ReaderAsk[] = $derived(
    this.all.filter((one) => one.state !== 'answered').map((one) => one.ask),
  )
  private readonly askedOf = new Set<(one: ReaderAsk) => void>()
  private readonly goneOf = new Set<(id: string) => void>()
  constructor() {
    windows.hear('reader-asked', ({ from, ask }) => {
      const theirs = ask as ReaderAsk
      if (!this.find(theirs.id)) this.put(theirs.id, { ask: theirs, state: 'theirs', from })
    })
    windows.hear('reader-gone', ({ id }) => this.put(String(id), null))
    windows.answers('reader-answer', (answer: string | null, id) => {
      if (this.find(id)?.state !== 'open') return null
      this.answer(id, answer)
      return true
    })
    windows.hear('reader-asked?', () => {
      for (const { ask, state } of this.all) if (state === 'open') windows.say('reader-asked', { ask })
    })
    windows.hear('bye', ({ from }) => {
      for (const one of this.all) if (one.state === 'theirs' && one.from === from) this.put(one.ask.id, null)
    })
    windows.say('reader-asked?')
  }
  private find(id: string): Asked | undefined {
    return this.all.find((one) => one.ask.id === id)
  }
  private put(id: string, now: Asked | null): void {
    const waited = this.waits(id)
    const others = this.all.filter((one) => one.ask.id !== id)
    this.all = now ? [...others, now] : others
    if (waited === this.waits(id)) return
    if (waited) for (const gone of [...this.goneOf]) gone(id)
    else if (now) for (const asked of [...this.askedOf]) asked(now.ask)
  }
  private waits(id: string): boolean {
    return this.waiting.some((one) => one.id === id)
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
      if (signal.aborted || !this.waits(id)) over()
    })
  }
  ask(question: Omit<ReaderAsk, 'id'>): ReaderAsk {
    const ask = { ...question, id: `ask_${identifier()}` }
    setTimeout(() => {
      this.answer(ask.id, null)
      this.put(ask.id, null)
    }, EXPIRES)
    windows.say('reader-asked', { ask })
    this.put(ask.id, { ask, state: 'open', hearing: new Set() })
    return ask
  }
  of(agent: string): ReaderAsk[] {
    return this.waiting.filter((one) => one.agent === agent)
  }
  knows(agent: string, id: string, thread?: string): boolean {
    const one = this.find(id)
    return !!one && one.state !== 'theirs' && one.ask.agent === agent && one.ask.thread === thread
  }
  answer(id: string, answer: string | null): void {
    const one = this.find(id)
    if (!one || one.state === 'answered') return
    if (one.state === 'theirs') {
      void windows.ask('reader-answer', answer, id).then((done) => done && this.put(id, null))
      return
    }
    const said = { answer }
    this.put(id, one.hearing.size ? null : { ask: one.ask, state: 'answered', said })
    for (const heard of one.hearing) heard(said)
    windows.say('reader-gone', { id })
    unshow(`ask-${id}`)
  }
  heard(id: string, patience: number, signal?: AbortSignal): Promise<Answered | null> {
    const one = this.find(id)
    if (!one || one.state === 'theirs') return Promise.resolve(null)
    if (one.state === 'answered') {
      this.put(id, null)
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
  keepOnly(agents: ReadonlySet<string>): void {
    for (const { ask, state } of this.all) {
      if (ask.thread || agents.has(ask.agent)) continue
      if (state === 'open') this.answer(ask.id, null)
      if (state === 'answered') this.put(ask.id, null)
    }
  }
}
export const asking = new Asking()
