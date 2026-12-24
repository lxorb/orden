import { movedTo, nameOf, samePath, type Share, within } from '../../platform/src/api'
import { unixLines } from '../../documents/src/api'
import { type FileOp, outlives } from '../../file-ops/src/api'
import { type ClosedTab, type Draft, unwritten } from './session'

export const MOST_CLOSED = 20
export interface LeftTab extends ClosedTab {
  instead?: string | null
}
export function tabMoved<T extends LeftTab>(closed: T, from: string, to: string): T {
  const path = closed.draft.path && movedTo(closed.draft.path, from, to)
  const instead = closed.instead && movedTo(closed.instead, from, to)
  if (!path && !instead) return closed
  return {
    ...closed,
    ...(path ? { draft: { ...closed.draft, path, name: nameOf(path) } } : {}),
    ...(instead ? { instead } : {}),
  }
}
export function wordless(closed: ClosedTab): ClosedTab {
  if (!closed.draft.dirty || closed.draft.path === null) return closed
  const draft: Draft = { ...closed.draft, dirty: false, doc: '' }
  delete draft.base
  delete draft.next
  return { ...closed, draft }
}
export class ClosedTabs {
  stack = $state.raw<ClosedTab[]>([])
  readonly any = $derived(this.stack.length > 0)
  record(closed: ClosedTab) {
    const stack = [...this.stack, closed]
    const old = stack.length - MOST_CLOSED
    this.stack = stack.filter((one, at) => at >= old || (one.draft.lent ? one.draft.dirty : unwritten(one)))
  }
  take(): ClosedTab[] {
    const last = this.stack.at(-1)
    if (!last) return []
    let from = this.stack.length - 1
    while (last.batch !== undefined && this.stack[from - 1]?.batch === last.batch) from -= 1
    const taken = this.stack.slice(from).reverse()
    this.stack = this.stack.slice(0, from)
    return taken
  }
  follow(op: FileOp) {
    if (op.op === 'removed') {
      const path = op.path
      this.remade((closed) => {
        const at = closed.draft.path
        if (at === null || within(path, at) === null || !closed.draft.dirty) return closed
        const draft: Draft = { ...closed.draft, path: null }
        delete draft.base
        delete draft.next
        return { ...closed, draft }
      })
      this.stack = this.stack.filter(({ draft }) => draft.path === null || outlives(op, draft.path))
      return
    }
    if (op.op === 'moved') this.remade((closed) => tabMoved(closed, op.from, op.to))
  }
  wroteAll(path: string, by: Share | null, words: string) {
    const says = ({ share, doc }: Draft) => share === by || unixLines(doc) === unixLines(words)
    this.remade((one) => (samePath(one.draft.path, path) && says(one.draft) ? wordless(one) : one))
  }
  landed<T extends { draft: Draft }>(owed: ClosedTab, land: () => T): T | null {
    if (!this.stack.includes(owed)) return null
    const { share } = owed.draft
    const landed = land()
    const same = (one: ClosedTab) => one === owed || (share !== undefined && one.draft.share === share)
    this.remade((one) => (same(one) ? { ...one, draft: landed.draft } : one))
    return landed
  }
  private remade(change: (closed: ClosedTab) => ClosedTab) {
    const stack = this.stack.map(change)
    if (stack.some((one, at) => one !== this.stack[at])) this.stack = stack
  }
  restore(closed: readonly ClosedTab[]) {
    this.stack = [...closed]
  }
}
