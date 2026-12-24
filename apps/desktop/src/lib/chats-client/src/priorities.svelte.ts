import { type Assigned, isLevel, type Lesson, type Level, levelIn, priorityAsk, type Said } from '@orden/chats/priority'
import { forget, isNumber, isRecord, isString, Kept, parsed, stored } from '../../platform/src/api'
import { KeptByAccount } from './kept-by-account'

const KEY = 'orden:chat-priorities'
const MOST_LESSONS = 50
const OWN_ROW = 'orden\norden\n'
export type Asker = (messages: { role: 'system' | 'user'; content: string }[]) => Promise<string>
export interface Heard extends Said {
  at: number
}
interface Sorting {
  assigned: Record<string, Assigned>
  lessons: Lesson[]
}
function chatOfKey(key: string): string | null {
  if (key.startsWith(OWN_ROW)) return key.slice(OWN_ROW.length)
  return key.includes('\n') ? null : key
}
function prioritiesOf(value: unknown): Sorting {
  const kept: Sorting = { assigned: {}, lessons: [] }
  if (!isRecord(value)) return kept
  if (isRecord(value.assigned)) {
    for (const [key, one] of Object.entries(value.assigned)) {
      const chat = chatOfKey(key)
      if (chat && isRecord(one) && isLevel(one.level) && isNumber(one.at)) {
        kept.assigned[chat] = {
          level: one.level,
          by: one.by === 'reader' ? 'reader' : 'ai',
          at: one.at,
        }
      }
    }
  }
  if (Array.isArray(value.lessons)) {
    kept.lessons = value.lessons.flatMap((one: unknown) =>
      isRecord(one) && isString(one.title) && isString(one.from) && isString(one.words) && isLevel(one.level)
        ? [{ title: one.title, from: one.from, words: one.words, level: one.level }]
        : [],
    )
  }
  return kept
}
const wasOn = (saved: unknown) => isRecord(saved) && saved.on === true
const written = (on: boolean, sorting: Sorting) => JSON.stringify({ on, ...sorting })
function sortedIn(saved: unknown): Sorting | null {
  const kept = prioritiesOf(saved)
  return kept.lessons.length || Object.keys(kept.assigned).length ? kept : null
}
const alike = (one: Assigned | undefined, other: Assigned | undefined) =>
  one?.level === other?.level && one?.by === other?.by && one?.at === other?.at
export class Priorities {
  private readonly kept = new KeptByAccount(KEY, sortedIn, prioritiesOf(null), (one) =>
    written(wasOn(stored(KEY)), one ?? prioritiesOf(null)),
  )
  private readonly turnedOn = new Kept(KEY, wasOn, {
    form: { read: parsed, text: (on) => written(on, prioritiesOf(stored(KEY))) },
  })
  constructor() {
    if (stored(`${KEY}-on`) === true) this.turnedOn.change(() => true)
    forget(`${KEY}-on`)
  }
  get on(): boolean {
    return this.turnedOn.value
  }
  get assigned(): Readonly<Record<string, Assigned>> {
    return this.kept.value.assigned
  }
  get lessons(): readonly Lesson[] {
    return this.kept.value.lessons
  }
  private ask: () => Asker | null = () => null
  useAsker(ask: () => Asker | null): void {
    this.ask = ask
  }
  setOn(on: boolean): void {
    this.turnedOn.change(() => on)
  }
  levelOf(chat: string): Level | null {
    return this.assigned[chat]?.level ?? null
  }
  reassign(chat: string, level: Level, about: { title: string; from: string; words: string }): void {
    const now = Date.now()
    this.kept.change((held) => ({
      ...held,
      assigned: { ...held.assigned, [chat]: { level, by: 'reader', at: held.assigned[chat]?.at ?? now } },
      lessons: [...held.lessons, { ...about, level }].slice(-MOST_LESSONS),
    }))
  }
  async heard(chat: string, title: string, newest: readonly Heard[]): Promise<Level | null> {
    const last = newest.at(-1)
    const asker = this.ask()
    if (!this.on || !asker || !last || last.mine) return null
    const held = this.assigned[chat]
    if (held && held.at >= last.at) return held.level
    const level = levelIn(await asker(priorityAsk(title, newest, this.lessons)))
    if (!level) return null
    this.kept.change((now) =>
      alike(now.assigned[chat], held)
        ? { ...now, assigned: { ...now.assigned, [chat]: { level, by: 'ai', at: last.at } } }
        : now,
    )
    return this.levelOf(chat)
  }
}
export const priorities = new Priorities()
