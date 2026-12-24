import type { Thread, Turn } from '../../../ai-providers/src/api'
import { without } from '../../../platform/src/api'
import type { Ended, Way } from '../commands/types'
import type { Around } from './gather'
import type { Mention } from './mentions'

export interface Queued {
  id: string
  text: string
  chips: Mention[]
  around: Around
  once?: Way
  signal?: AbortSignal
  settle?: (ended: Ended) => void
  at: 'gathering' | 'leaving' | 'taken' | 'steering' | 'next' | 'back'
}
type Line = readonly Queued[]
export const queuedWords = (text: string): Queued => ({
  id: crypto.randomUUID(),
  text,
  chips: [],
  around: { front: null, selection: '' },
  at: 'next',
})
const isQueued = (one: Queued): boolean => one.at === 'next' || one.at === 'back'
const isSteering = (one: Queued): boolean => one.at === 'steering'
const isLeaving = (one: Queued): boolean => one.at === 'leaving' || one.at === 'taken'
const isOnItsWay = (one: Queued): boolean => !isQueued(one)
const isWrittenWith = ({ own, turns }: Thread, { id, at }: Queued): boolean =>
  at !== 'taken' || (own?.turns ?? turns).some(({ draft }) => draft?.id === id)

export class Sends {
  private lines = $state.raw<Readonly<Record<string, Line>>>({})
  readonly every = $derived(Object.entries(this.lines))
  readonly queued = $derived<Readonly<Record<string, Line>>>(
    Object.fromEntries(this.every.flatMap(([id, line]) => (line.some(isQueued) ? [[id, line.filter(isQueued)]] : []))),
  )
  readonly steering = $derived<Readonly<Record<string, readonly string[]>>>(
    Object.fromEntries(this.every.map(([id, line]) => [id, line.filter(isSteering).map((one) => one.text)])),
  )
  private line(id: string, change: (was: Line) => Line): void {
    const was = this.lines[id] ?? []
    const now = change(was)
    if (now.length) this.lines = { ...this.lines, [id]: now }
    else if (was.length) this.lines = without(this.lines, id)
  }
  private mark(id: string, which: (one: Queued) => boolean, at: Queued['at']): void {
    this.line(id, (was) => was.map((one) => (which(one) ? { ...one, at } : one)))
  }
  last(id: string, send: Queued): void {
    this.line(id, (was) => [...was, send])
  }
  ahead(id: string, send: Queued): void {
    this.drop(id, send.id)
    this.line(id, (was) => [...was.filter(isOnItsWay), send, ...was.filter(isQueued)])
  }
  drop(id: string, send: string): void {
    this.line(id, (was) => was.filter((one) => one.id !== send))
  }
  clear(id: string): void {
    this.line(id, () => [])
  }
  reword(id: string, send: string, text: string): void {
    this.line(id, (was) => was.map((one) => (one.id === send ? { ...one, text } : one)))
  }
  reorder(id: string, from: number, to: number): void {
    const list = this.queued[id]?.slice() ?? []
    list.splice(Math.max(0, to), 0, ...list.splice(from, 1))
    this.line(id, (was) => [...was.filter(isOnItsWay), ...list])
  }
  hold(id: string, back: boolean): void {
    this.mark(id, isQueued, back ? 'back' : 'next')
  }
  took(id: string, turn: Turn): void {
    const first = this.lines[id]?.find((one) => isSteering(one) && one.text === turn.draft?.text)
    if (!first || !turn.draft) return
    turn.draft.id = first.id
    this.line(id, (was) => was.map((one) => (one === first ? { ...one, at: 'taken' } : one)))
  }
  refused(id: string, send: string, back: boolean): void {
    this.mark(id, (one) => isSteering(one) && one.id === send, back ? 'back' : 'next')
  }
  gathered(id: string, send: string): void {
    this.mark(id, (one) => one.id === send, 'leaving')
  }
  unsaid(thread: Thread, send: string | undefined, back: boolean): void {
    const left = (one: Queued) => isLeaving(one) && (one.id === send || !isWrittenWith(thread, one))
    const unasked = (one: Queued) => one.at === 'gathering' || isSteering(one) || left(one)
    this.mark(thread.id, unasked, back ? 'back' : 'next')
  }
  leaving(thread: Thread): (written: boolean) => void {
    const { id } = thread
    const sent = this.lines[id]?.filter((one) => isLeaving(one) && isWrittenWith(thread, one)) ?? []
    return (written) => {
      this.line(id, (was) => was.filter((one) => !sent.includes(one) || !(written || one.settle)))
      this.mark(id, (one) => sent.includes(one), 'back')
    }
  }
}
