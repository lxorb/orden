import type { Draft } from '../../../ai-providers/src/api'
import { type Chat, isAway, isHeld, isLive, isQueued, isUp, next, START, type TurnEvent, type Word } from './turn'

type Drive = (id: string, was: Chat, now: Chat) => void
const shownIn = ({ turn, words }: Chat): Draft | undefined => {
  const word = words.find((one) => one.at === 'going')
  if (!word) return undefined
  if (word.work) return turn.at === 'claiming' ? undefined : word.shown
  const { text, chips } = word
  return { text, attachments: chips.flatMap(({ label, image }) => (image ? [{ label, image }] : [])) }
}
const queueOf = ({ words }: Chat): readonly Word[] => words.filter((one) => isQueued(one) && !one.work)

class Turns {
  private each = $state.raw<Readonly<Record<string, Chat>>>({})
  drive: Drive = () => undefined
  readonly every = $derived(Object.entries(this.each))
  readonly running = $derived(this.every.flatMap(([id, one]) => (isLive(one.turn) ? [id] : [])))
  readonly pending = $derived(this.by(shownIn))
  readonly queued = $derived(this.by((one) => (queueOf(one).length ? queueOf(one) : undefined)))
  readonly steering = $derived(this.by(({ words }) => words.flatMap((one) => (one.at === 'steering' ? one.text : []))))
  readonly resets = $derived(
    this.by(({ turn }) =>
      'until' in turn && turn.until !== null ? { until: turn.until, waiting: turn.at === 'waiting' } : undefined,
    ),
  )
  private by<T>(read: (one: Chat) => T | undefined): Readonly<Record<string, T>> {
    return Object.fromEntries(
      this.every.flatMap(([id, one]) => {
        const value = read(one)
        return value === undefined ? [] : [[id, value]]
      }),
    )
  }
  of(id: string): Chat {
    return this.each[id] ?? START
  }
  isAway(id: string): boolean {
    return isAway(this.of(id).turn)
  }
  isHeld(id: string): boolean {
    return isHeld(this.of(id).turn)
  }
  isUp(id: string, run: number): boolean {
    const { turn } = this.of(id)
    return isUp(turn) && turn.run === run
  }
  step(id: string, event: TurnEvent): void {
    const was = this.of(id)
    const now = next(was, event)
    if (now === was) return
    this.each = { ...this.each, [id]: now }
    this.drive(id, was, now)
  }
}
export const turns = new Turns()
