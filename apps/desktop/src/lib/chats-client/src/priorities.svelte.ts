import { type Assigned, isLevel, type Lesson, type Level, levelIn, priorityAsk, type Said } from '@orden/chats/priority'
import { account } from '../../accounts/src/api'
import { heardElsewhere, isNumber, isRecord, isString, keepJson, stored } from '../../platform/src/api'

const KEY = 'orden:chat-priorities'
const MOST_LESSONS = 50
const OWN_ROW = 'orden\norden\n'
export type Asker = (messages: { role: 'system' | 'user'; content: string }[]) => Promise<string>
export interface Heard extends Said {
  at: number
}
interface Kept {
  on: boolean
  assigned: Record<string, Assigned>
  lessons: Lesson[]
}
function chatOfKey(key: string): string | null {
  if (key.startsWith(OWN_ROW)) return key.slice(OWN_ROW.length)
  return key.includes('\n') ? null : key
}
function keptOf(value: unknown): Kept {
  const kept: Kept = { on: false, assigned: {}, lessons: [] }
  if (!isRecord(value)) return kept
  kept.on = value.on === true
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
export class Priorities {
  on = $state(false)
  assigned = $state.raw<Readonly<Record<string, Assigned>>>({})
  lessons = $state.raw<readonly Lesson[]>([])
  private ask: () => Asker | null = () => null
  constructor() {
    this.restore()
  }
  restore(): void {
    const kept = keptOf(stored(KEY))
    this.on = kept.on
    this.assigned = kept.assigned
    this.lessons = kept.lessons
  }
  forget(): void {
    this.assigned = {}
    this.lessons = []
    this.keep()
  }
  useAsker(ask: () => Asker | null): void {
    this.ask = ask
  }
  private keep(): void {
    keepJson(KEY, {
      on: this.on,
      assigned: { ...this.assigned },
      lessons: [...this.lessons],
    } satisfies Kept)
  }
  setOn(on: boolean): void {
    this.on = on
    this.keep()
  }
  levelOf(chat: string): Level | null {
    return this.assigned[chat]?.level ?? null
  }
  private assign(chat: string, one: Assigned): void {
    this.assigned = { ...this.assigned, [chat]: one }
    this.keep()
  }
  reassign(chat: string, level: Level, about: { title: string; from: string; words: string }): void {
    this.assign(chat, { level, by: 'reader', at: this.assigned[chat]?.at ?? Date.now() })
    this.lessons = [...this.lessons, { ...about, level }].slice(-MOST_LESSONS)
    this.keep()
  }
  async heard(chat: string, title: string, newest: readonly Heard[]): Promise<Level | null> {
    const last = newest.at(-1)
    const asker = this.ask()
    if (!this.on || !asker || !last || last.mine) return null
    const held = this.assigned[chat]
    if (held && held.at >= last.at) return held.level
    const level = levelIn(await asker(priorityAsk(title, newest, this.lessons)))
    if (!level) return null
    this.assign(chat, { level, by: 'ai', at: last.at })
    return level
  }
}
export const priorities = new Priorities()
heardElsewhere([KEY], () => priorities.restore())
account.forgetWithSession(() => priorities.forget())
