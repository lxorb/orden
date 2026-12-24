import {
  type Folded,
  Kept,
  KeptBySpace,
  type Pace,
  readEach,
  relativeTo,
  without,
  withNewest,
} from '../../platform/src/api'
import { moving } from '../../file-ops/src/api'

export type Landing = 'within' | 'across' | 'back'
export interface Lying<Own, Went> {
  read: (saved: unknown) => Went | null
  cut: (held: Own, at: string, root: string) => { left: Partial<Own>; went: Went } | null
  lay: (held: Own, at: string, went: Went, how: Landing) => Partial<Own>
}
export const NOWHERE: Lying<object, never> = { read: () => null, cut: () => null, lay: () => ({}) }
const MOST_BURIED = 200
export abstract class KeptByPath<T extends Own & Folded, Own extends object, Went> extends KeptBySpace<T> {
  private readonly buried: Kept<Record<string, Went>>
  constructor(
    key: string,
    read: (saved: unknown) => Record<string, T>,
    empty: T,
    private readonly lying: Lying<Own, Went>,
    pace?: Pace,
  ) {
    super(key, read, empty, pace)
    this.buried = new Kept(`${key}-buried`, (saved) => readEach(saved, lying.read))
  }
  protected abstract mine(root: string, make: (held: Own) => Partial<Own>): void
  moved(from: string, to: string, root: string | null, into: string | null = root): void {
    if (root === null || from === to) return
    const { was, there, now, across } = moving(from, to, root, into)
    if (!was) return
    if (now !== null && !across) {
      this.shift(root, was, now)
      return
    }
    const went = this.lift(root, was)
    if (went !== null && now !== null) this.land(there, now, went, 'across')
  }
  gone(path: string, root: string | null, back?: string): void {
    const at = root === null ? '' : relativeTo(root, path)
    if (root === null || !at || !back) return
    const went = this.lift(root, at)
    if (went !== null) this.buried.change((all) => withNewest(all, back, went, MOST_BURIED))
  }
  cameBack(path: string, root: string | null, back: string): void {
    const at = root === null ? '' : relativeTo(root, path)
    const went = this.buried.now[back]
    if (root === null || !at || went === undefined) return
    this.buried.change((all) => without(all, back))
    this.land(root, at, went, 'back')
  }
  protected shift(root: string, was: string, now: string): void {
    this.mine(root, (held) => {
      const cut = this.lying.cut(held, was, root)
      return cut ? { ...cut.left, ...this.lying.lay({ ...held, ...cut.left }, now, cut.went, 'within') } : {}
    })
  }
  private lift(root: string, at: string): Went | null {
    let went: Went | null = null
    this.mine(root, (held) => {
      const cut = this.lying.cut(held, at, root)
      went = cut?.went ?? null
      return cut?.left ?? {}
    })
    return went
  }
  private land(root: string, at: string, went: Went, how: Landing): void {
    this.mine(root, (held) => this.lying.lay(held, at, went, how))
  }
}
