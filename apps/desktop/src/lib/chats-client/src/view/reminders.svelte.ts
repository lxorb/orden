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
function reminderOf(value: unknown): Reminder | null {
  if (!isRecord(value)) return null
  const { id, chat, message, author, seq, line, at, sentAt } = value
  if (!isString(id) || !isString(chat) || !isString(message) || !isWho(author)) return null
  if (!isNumber(seq) || !isString(line) || !isNumber(at)) return null
  if (sentAt !== null && !isNumber(sentAt)) return null
  return { id, chat, message, author, seq, line, at, sentAt }
}
type Change = (now: readonly Reminder[]) => readonly Reminder[]
const without =
  (id: string): Change =>
  (now) =>
    now.filter((one) => one.id !== id)
const having =
  (made: Reminder): Change =>
  (now) => [...without(made.id)(now), made]
const ringOf = ({ id, at }: Reminder) => `${id} ${String(at)}`
export class Reminders {
  private told = $state.raw<readonly Reminder[]>([])
  private asking = $state.raw<readonly Change[]>([])
  private rung = $state.raw<Readonly<Record<string, number>>>({})
  private last: Promise<Change | null> = Promise.resolve(null)
  private session = new AbortController()
  private timer: ReturnType<typeof setTimeout> | undefined
  private ringing: Ringing | null = null
  readonly list: Reminder[] = $derived(
    this.asking
      .reduce((now, make) => make(now), this.told)
      .map((one) => ({ ...one, sentAt: one.sentAt ?? this.rung[ringOf(one)] ?? null })),
  )
  readonly waiting: Reminder[] = $derived(this.list.filter((one) => one.sentAt === null).sort((a, b) => a.at - b.at))
  readonly went: Reminder[] = $derived(
    this.list.filter((one) => one.sentAt !== null).sort((a, b) => (b.sentAt ?? 0) - (a.sentAt ?? 0)),
  )
  ringWith(ringing: Ringing): void {
    this.ringing = ringing
    this.arm()
  }
  private async ask(make: Change, send: () => Promise<Change | null>, refused = ''): Promise<boolean> {
    const { signal } = this.session
    const next = () => (signal.aborted ? null : send())
    this.asking = [...this.asking, make]
    this.arm()
    this.last = this.last.then(next, next)
    const answer = await this.last
    if (signal.aborted) return false
    if (answer) this.told = answer(this.told)
    this.asking = this.asking.filter((one) => one !== make)
    this.arm()
    if (!answer && refused) said.say(refused)
    return answer !== null
  }
  load(): Promise<boolean> {
    return this.ask(
      (now) => now,
      async () => {
        const answer = await listReminders()
        if (!isRecord(answer) || !Array.isArray(answer.reminders)) return null
        const listed = answer.reminders.flatMap((one) => reminderOf(one) ?? [])
        return () => listed
      },
    )
  }
  find(chat: string, message: string): Reminder | undefined {
    return this.waiting.find((one) => one.chat === chat && one.message === message)
  }
  add(chat: string, message: Message, at: number): Promise<boolean> {
    const id = this.find(chat, message.id)?.id ?? ulid(Date.now(), Math.random)
    const asked = {
      chat,
      message: message.id,
      author: message.author,
      seq: message.seq,
      line: firstLine(message.body) || (message.files[0]?.name ?? ''),
      at,
    }
    return this.ask(
      having({ id, ...asked, sentAt: null }),
      async () => {
        const kept = reminderOf(await putReminder(id, asked))
        return kept && having(kept)
      },
      'The reminder could not be set',
    )
  }
  cancel(id: string): Promise<boolean> {
    const gone = without(id)
    return this.ask(gone, async () => ((await dropReminder(id)) ? gone : null), 'The reminder could not be cancelled')
  }
  forget(): void {
    clearTimeout(this.timer)
    this.session.abort()
    this.session = new AbortController()
    this.last = Promise.resolve(null)
    this.told = []
    this.asking = []
    this.rung = {}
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
      this.rung = { ...this.rung, ...Object.fromEntries(due.map((one) => [ringOf(one), at])) }
      if (this.ringing?.leads()) for (const one of due) this.ringing.ring(one)
    }
    this.arm()
  }
}
export const reminders = new Reminders()
account.forgetWithSession(() => reminders.forget())
