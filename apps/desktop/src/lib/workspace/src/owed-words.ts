import { BUSY, type Saved } from '@orden/contracts'

export type Said = { readonly kind: Saved['kind'] | 'placed' } | { readonly kind: 'missed'; readonly error: unknown }
export interface Failed {
  readonly times: number
  readonly error: unknown
  readonly told: boolean
  readonly putOff: boolean
}
export interface Step<W> {
  readonly owes: 'nothing' | 'write' | 'answer'
  readonly air: readonly W[]
  readonly failed: Failed | null
  readonly placed: boolean
}
export type SaveEvent<W> =
  | { readonly kind: 'owed' }
  | { readonly kind: 'sent'; readonly write: W }
  | { readonly kind: 'late'; readonly write: W }
  | { readonly kind: 'back'; readonly write: W; readonly said: Said; readonly dirty: boolean }
export const REFUSALS_TOLD = 3
const BUSY_TOLD = 5
export const AT_REST: Step<never> = { owes: 'nothing', air: [], failed: null, placed: false }
export const untried = ({ owes, failed }: Step<unknown>) => owes === 'write' && (!failed || failed.putOff)
function missed(before: Failed | null, error: unknown): Failed {
  const times = (before?.times ?? 0) + 1
  const told = before?.told === true || times >= (String(error) === BUSY ? BUSY_TOLD : REFUSALS_TOLD)
  return { times, error, told, putOff: false }
}
export function next<W>(step: Step<W>, event: SaveEvent<W>): Step<W> {
  switch (event.kind) {
    case 'owed':
      return { ...step, owes: 'write' }
    case 'sent':
      return { ...step, owes: 'nothing', air: [...step.air, event.write] }
    case 'late': {
      const failed = { times: 0, error: 'no answer', putOff: false, ...step.failed, told: true }
      return step.air.includes(event.write) ? { ...step, failed } : step
    }
    case 'back':
      return back({ ...step, air: step.air.filter((one) => one !== event.write) }, event.said, event.dirty)
  }
}
function back<W>(step: Step<W>, said: Said, dirty: boolean): Step<W> {
  const due = step.owes === 'write' || dirty
  switch (said.kind) {
    case 'written':
      return { ...step, owes: due ? 'write' : 'nothing', failed: null, placed: false }
    case 'missed': {
      if (!due) return { ...step, owes: 'nothing', failed: null }
      return { ...step, owes: 'write', failed: missed(step.failed, said.error) }
    }
    case 'placed':
      return { ...step, owes: 'write', placed: true }
    case 'deferred':
    case 'refused':
      if (!due) return { ...step, owes: 'nothing', failed: null }
      return {
        ...step,
        owes: step.owes === 'write' ? 'write' : 'answer',
        failed: step.failed && { ...step.failed, putOff: true },
      }
    case 'gone':
      return { ...step, failed: null, placed: false }
  }
}
