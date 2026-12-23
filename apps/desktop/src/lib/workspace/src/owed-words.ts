import type { Saved } from '@orden/contracts'

export type Said = { readonly kind: Saved['kind'] | 'placed' } | { readonly kind: 'missed'; readonly error: unknown }
export interface Step<W> {
  readonly owes: 'nothing' | 'write' | 'answer'
  readonly air: readonly W[]
  readonly failed: { readonly times: number; readonly error: unknown } | null
  readonly placed: boolean
}
export type SaveEvent<W> =
  | { readonly kind: 'owed' }
  | { readonly kind: 'sent'; readonly write: W }
  | { readonly kind: 'back'; readonly write: W; readonly said: Said; readonly dirty: boolean }
export const AT_REST: Step<never> = { owes: 'nothing', air: [], failed: null, placed: false }
export function next<W>(step: Step<W>, event: SaveEvent<W>): Step<W> {
  switch (event.kind) {
    case 'owed':
      return { ...step, owes: 'write' }
    case 'sent':
      return { ...step, owes: 'nothing', air: [...step.air, event.write] }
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
      return { ...step, owes: 'write', failed: { times: (step.failed?.times ?? 0) + 1, error: said.error } }
    }
    case 'placed':
      return { ...step, owes: 'write', placed: true }
    case 'deferred':
      return { ...step, owes: step.owes === 'write' ? 'write' : dirty ? 'answer' : 'nothing', failed: null }
    case 'refused':
      return { ...step, failed: null }
    case 'gone':
      return { ...step, failed: null, placed: false }
  }
}
