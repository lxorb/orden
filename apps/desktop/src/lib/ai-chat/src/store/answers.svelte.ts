import type { Draft } from '../../../ai-providers/src/api'
import { atMoment, without } from '../../../platform/src/api'
import { type Answer, type AnswerEvent, isLive, nextAnswer } from './answer'

const AFTER_RESET = 30_000

export class Answers {
  private each = $state.raw<Readonly<Record<string, Answer>>>({})
  private timers: Readonly<Record<string, () => void>> = {}
  private readonly live = $derived(
    Object.entries(this.each).flatMap(([id, one]) => (isLive(one) ? [{ id, sent: one.sent }] : [])),
  )
  readonly running = $derived<readonly string[]>(this.live.map((one) => one.id))
  readonly pending = $derived<Record<string, Draft>>(
    Object.fromEntries(this.live.flatMap(({ id, sent }) => (sent ? [[id, sent]] : []))),
  )
  readonly resets = $derived<Record<string, { until: number; waiting: boolean }>>(
    Object.fromEntries(
      Object.entries(this.each).flatMap(([id, one]) =>
        one.at === 'limited' || one.at === 'waiting' ? [[id, { until: one.until, waiting: one.at === 'waiting' }]] : [],
      ),
    ),
  )
  constructor(private readonly due: (id: string) => void) {}
  of(id: string): Answer | undefined {
    return this.each[id]
  }
  busy(id: string): boolean {
    return this.running.includes(id) || this.of(id)?.at === 'waiting'
  }
  step(id: string, event: AnswerEvent): Answer | undefined {
    const was = this.each[id]
    const now = nextAnswer(was, event)
    if (now === was) return was
    this.each = now ? { ...this.each, [id]: now } : without(this.each, id)
    this.timers[id]?.()
    this.timers = without(this.timers, id)
    if (now?.at === 'waiting')
      this.timers = { ...this.timers, [id]: atMoment(now.until + AFTER_RESET, () => this.due(id)) }
    return was
  }
  keeping(id: string, kept: Promise<void>): void {
    this.step(id, { type: 'keeping', kept })
    const done = () => void this.step(id, { type: 'kept', kept })
    kept.then(done, done)
  }
}
