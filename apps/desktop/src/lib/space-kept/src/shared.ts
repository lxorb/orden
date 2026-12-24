import { untrack } from 'svelte'
import { unlike } from '@orden/contracts'
import {
  type Folded,
  type Folding,
  isRecord,
  Kept,
  KeptBySpace,
  meet,
  type Pace,
  readEach,
  relativeTo,
  spacesOf,
  without,
  withNewest,
} from '../../platform/src/api'
import { moving } from '../../file-ops/src/api'
import type { By, Calls, Said } from './pushing'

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
interface Told<Own> {
  said: Said | undefined
  tried: Own | undefined
}
type Held<Own> = Own & Folded & Told<Own>
const differ = (one: object, other: object) => unlike({ ...one }, { ...other }).length > 0
const parts = (own: object, field: string): Record<string, unknown> => ({ ...(own as Record<string, object>)[field] })
export abstract class SharedBySpace<Own extends object, Went = never> extends KeptByPath<Held<Own>, Own, Went> {
  protected readonly readers: boolean = false
  private readonly folding: Folding<Own>
  private readonly telling = new Map<string, Promise<void>>()
  constructor(
    key: string,
    private readonly own: (one: Record<string, unknown>) => Own,
    empty: Own,
    folding: Omit<Folding<Own>, 'same'> & Partial<Folding<Own>>,
    lying: Lying<Own, Went>,
    pace?: Pace,
  ) {
    const told = (one: Record<string, unknown>): Told<Own> => ({
      said: isRecord(one.said) ? one.said : one.sent === false ? {} : undefined,
      tried: isRecord(one.tried) ? own(one.tried) : one.sent === true ? own(one) : undefined,
    })
    super(
      key,
      (saved) => spacesOf(saved, (one) => ({ ...own(one), ...told(one) })),
      { ...empty, account: null, said: undefined, tried: undefined },
      lying,
      pace,
    )
    const same = (one: Own, other: Own) =>
      Object.keys(empty).every((field) => !unlike(parts(one, field), parts(other, field)).length)
    this.folding = { same, ...folding }
  }
  protected abstract send(calls: Calls, by: By, spaceId: string, own: Own, was: Said): Promise<Said>
  protected abstract heard(root: string, said: Said): Partial<Own>
  protected mine(root: string, make: (held: Own) => Partial<Own>): void {
    if (this.alter(root, (held) => ({ ...held, ...make(held) }))) this.soon(root)
  }
  protected async meets(root: string, said: Said, account: string, readOnly = false): Promise<void> {
    if (this.met(root, said, account, readOnly)) await this.push(root)
  }
  protected push(root: string): Promise<void> {
    const telling = this.telling.get(root) ?? this.tell(root)
    this.telling.set(root, telling)
    return telling
  }
  private owes(root: string, held: Held<Own>): boolean {
    return !!held.tried || (!!held.said && !this.folding.same(this.with(root, held, held.said), held))
  }
  private met(root: string, said: Said, account: string, readOnly = false): boolean {
    let tell = false
    this.alter(root, (held) => {
      const theirs = this.with(root, held, said)
      const { fold } = this.folding
      const ours = held.account === account
      const based = ours && held.said ? this.with(root, held, held.said) : undefined
      const tried = ours ? held.tried : undefined
      const base = based && tried ? fold(based, tried, true, held) : (based ?? tried)
      const known = { account: held.account, sent: !this.owes(root, held) }
      const met = meet<Own>(known, account, held, theirs, this.folding, readOnly, base)
      tell = met?.tell ?? false
      const still = tell && based && tried ? this.bare(fold(theirs, tried, true, based)) : undefined
      return { ...held, ...(met?.value ?? theirs), account, said, tried: still }
    })
    return tell
  }
  private bare(held: object): Own {
    return this.own({ ...held })
  }
  private with(root: string, held: Held<Own>, said: Said): Held<Own> {
    return { ...held, ...this.heard(root, said) }
  }
  private async tell(root: string): Promise<void> {
    const { fold, same } = this.folding
    const now = () => untrack(() => this.held(root))
    try {
      const { answered, reached, refreshed } = await import('./pushing')
      for (let more = true; more;) {
        const { said: was, account } = now()
        const way = this.owes(root, now()) ? reached(root, this.readers) : null
        if (!way || !was || account === null) return
        const own = this.bare(now())
        this.alter(root, (held) => {
          const based = this.with(root, held, was)
          return { ...held, tried: this.bare(fold(held.tried ?? based, own, true, based)) }
        })
        const answer = await answered(this.send(way.calls, way.signIn, way.spaceId, own, was))
        if (!answer || now().account !== account) return
        if (answer.landed) {
          const { said } = answer
          this.alter(root, (held) => ({ ...held, said, tried: undefined }))
          if (!this.owes(root, now())) await refreshed()
          more = !same(now(), own)
        } else {
          this.met(root, answer.said, account)
          more = differ(answer.said, was)
        }
      }
    } finally {
      this.telling.delete(root)
    }
  }
}
