import { type Assigned, isLevel, type Lesson, type Level, levelIn, priorityAsk, type Said } from '@orden/chats/priority'
import { account } from '../../accounts/src/api'
import { isNumber, isRecord, isString, Kept } from '../../platform/src/api'

const MOST_LESSONS = 50
const OWN_ROW = 'orden\norden\n'
export type Asker = (messages: { role: 'system' | 'user'; content: string }[]) => Promise<string>
export interface Heard extends Said {
  at: number
}
interface Sorting {
  on: boolean
  assigned: Record<string, Assigned>
  lessons: Lesson[]
}
function chatOfKey(key: string): string | null {
  if (key.startsWith(OWN_ROW)) return key.slice(OWN_ROW.length)
  return key.includes('\n') ? null : key
}
function prioritiesOf(value: unknown): Sorting {
  const kept: Sorting = { on: false, assigned: {}, lessons: [] }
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
  private readonly kept = new Kept('orden:chat-priorities', prioritiesOf)
  get on(): boolean {
    return this.kept.value.on
  }
  get assigned(): Readonly<Record<string, Assigned>> {
    return this.kept.value.assigned
  }
  get lessons(): readonly Lesson[] {
    return this.kept.value.lessons
  }
  private ask: () => Asker | null = () => null
  forget(): void {
    this.kept.change(({ on }) => ({ on, assigned: {}, lessons: [] }))
  }
  useAsker(ask: () => Asker | null): void {
    this.ask = ask
  }
  setOn(on: boolean): void {
    this.kept.change((held) => ({ ...held, on }))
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
    this.kept.change((now) => ({
      ...now,
      assigned: { ...now.assigned, [chat]: { level, by: 'ai', at: last.at } },
    }))
    return level
  }
}
export const priorities = new Priorities()
account.forgetWithSession(() => priorities.forget())
