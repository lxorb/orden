import type { Message, Who } from '@orden/chats'
import { ulid } from '@orden/chats/ids'
import { isWho } from '@orden/chats/wire'
import { account } from '../../../accounts/src/api'
import { isNumber, isRecord, isString } from '../../../platform/src/api'
import { said } from '../../../ui-kit/src/api'
import { dropReminder, listReminders, putReminder } from '../http'
import { firstLine } from './body'

export interface Reminder {
  id: string
  chat: string
  message: string
  author: Who
  seq: number
  line: string
  at: number
  sentAt: number | null
}
export interface Ringing {
  ring: (reminder: Reminder) => void
  leads: () => boolean
}
const LONGEST_WAIT = 2 ** 31 - 1
export function reminderOf(value: unknown): Reminder | null {
  if (!isRecord(value)) return null
  const { id, chat, message, author, seq, line, at, sentAt } = value
  if (!isString(id) || !isString(chat) || !isString(message) || !isWho(author)) return null
  if (!isNumber(seq) || !isString(line) || !isNumber(at)) return null
  if (sentAt !== null && !isNumber(sentAt)) return null
  return { id, chat, message, author, seq, line, at, sentAt }
}
export class Reminders {
  list = $state.raw<Reminder[]>([])
  read = $state(false)
  private timer: ReturnType<typeof setTimeout> | undefined
  private ringing: Ringing | null = null
  readonly waiting: Reminder[] = $derived(this.list.filter((one) => one.sentAt === null).sort((a, b) => a.at - b.at))
  readonly went: Reminder[] = $derived(
    this.list.filter((one) => one.sentAt !== null).sort((a, b) => (b.sentAt ?? 0) - (a.sentAt ?? 0)),
  )
  ringWith(ringing: Ringing): void {
    this.ringing = ringing
    this.arm()
  }
  async load(): Promise<void> {
    const answer = await listReminders()
    if (!isRecord(answer) || !Array.isArray(answer.reminders)) return
    this.list = answer.reminders.flatMap((one) => reminderOf(one) ?? [])
    this.read = true
    this.arm()
  }
  find(chat: string, message: string): Reminder | undefined {
    return this.waiting.find((one) => one.chat === chat && one.message === message)
  }
  async add(chat: string, message: Message, at: number): Promise<boolean> {
    const old = this.find(chat, message.id)
    const made: Reminder = {
      id: old?.id ?? ulid(Date.now(), Math.random),
      chat,
      message: message.id,
      author: message.author,
      seq: message.seq,
      line: firstLine(message.body) || (message.files[0]?.name ?? ''),
      at,
      sentAt: null,
    }
    const before = this.list
    this.list = [...before.filter((one) => one.id !== made.id), made]
    this.arm()
    const kept = reminderOf(
      await putReminder(made.id, {
        chat,
        message: made.message,
        author: made.author,
        seq: made.seq,
        line: made.line,
        at,
      }),
    )
    if (!kept) {
      this.list = this.list.filter((one) => one.id !== made.id).concat(before.filter((one) => one.id === made.id))
      this.arm()
      said.say('The reminder could not be set')
      return false
    }
    this.list = this.list.map((one) => (one.id === made.id ? kept : one))
    return true
  }
  async cancel(id: string): Promise<void> {
    const gone = this.list.find((one) => one.id === id)
    if (!gone) return
    this.list = this.list.filter((one) => one.id !== id)
    this.arm()
    if (!(await dropReminder(id))) {
      this.list = [...this.list, gone]
      this.arm()
      said.say('The reminder could not be cancelled')
    }
  }
  forget(): void {
    clearTimeout(this.timer)
    this.list = []
    this.read = false
  }
  private arm(): void {
    clearTimeout(this.timer)
    const next = this.waiting[0]
    if (!next || !this.ringing) return
    this.timer = setTimeout(() => this.due(), Math.min(LONGEST_WAIT, Math.max(0, next.at - Date.now())))
  }
  private due(): void {
    const at = Date.now()
    const due = this.waiting.filter((one) => one.at <= at)
    if (due.length) {
      this.list = this.list.map((one) => (one.sentAt === null && one.at <= at ? { ...one, sentAt: at } : one))
      if (this.ringing?.leads()) for (const one of due) this.ringing.ring(one)
    }
    this.arm()
  }
}
export const reminders = new Reminders()
account.forgetWithSession(() => reminders.forget())
