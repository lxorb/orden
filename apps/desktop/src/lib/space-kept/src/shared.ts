import { untrack } from 'svelte'
import { turned, unlike } from '@orden/contracts'
import {
  asRecord,
  type Folded,
  type Folding,
  isRecord,
  Kept,
  KeptBySpace,
  type KeyWith,
  listTurned,
  meet,
  type Pace,
  readEach,
  relativeTo,
  spacesOf,
  without,
  withNewest,
  within,
} from '../../platform/src/api'
import { moving } from '../../file-ops/src/api'
import type { Said } from './pushing'

export const under = (path: string, folder: string, root?: string): boolean =>
  !!folder && within(folder, path, root) !== null
export type Landing = 'within' | 'across' | 'back'
export interface Lying<Own, Went> {
  read: (saved: unknown) => Went | null
  cut: (held: Own, at: string, root: string) => { left: Partial<Own>; went: Went } | null
  lay: (held: Own, at: string, went: Went, how: Landing) => Partial<Own>
}
const MOST_BURIED = 200
export abstract class KeptByPath<T extends Own & Folded, Own extends object, Went> extends KeptBySpace<T> {
  private readonly buried: Kept<Record<string, Went>>
  constructor(
    key: KeyWith<'-buried'>,
    read: (saved: unknown) => Record<string, T>,
    empty: T,
    private readonly lying: Lying<Own, Went> | undefined,
    pace?: Pace,
  ) {
    super(key, read, empty, pace)
    this.buried = new Kept(`${key}-buried`, (saved) => readEach<Went>(saved, (one) => lying?.read(one) ?? null))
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
    const went = this.wentFrom(root, was)
    if (went !== null && now !== null) this.land(there, now, went, 'across')
    this.lift(root, was)
  }
  gone(path: string, root: string | null, back?: string): void {
    const at = root === null ? '' : relativeTo(root, path)
    if (root === null || !at || !back) return
    const went = this.wentFrom(root, at)
    if (went !== null) this.buried.change((all) => withNewest(all, back, went, MOST_BURIED))
    this.lift(root, at)
  }
  cameBack(path: string, root: string | null, back: string): void {
    const at = root === null ? '' : relativeTo(root, path)
    const went = this.buried.now[back]
    if (root === null || !at || went === undefined) return
    this.land(root, at, went, 'back')
    this.buried.change((all) => without(all, back))
  }
  protected shift(root: string, was: string, now: string): void {
    this.mine(root, (held) => {
      const cut = this.lying?.cut(held, was, root)
      return cut ? { ...cut.left, ...this.lying?.lay({ ...held, ...cut.left }, now, cut.went, 'within') } : {}
    })
  }
  private wentFrom(root: string, at: string): Went | null {
    return (
      this.lying?.cut(
        untrack(() => this.held(root)),
        at,
        root,
      )?.went ?? null
    )
  }
  private lift(root: string, at: string): void {
    this.mine(root, (held) => this.lying?.cut(held, at, root)?.left ?? {})
  }
  private land(root: string, at: string, went: Went, how: Landing): void {
    this.mine(root, (held) => this.lying?.lay(held, at, went, how) ?? {})
  }
}
interface Told<Own> {
  said: Said | undefined
  tried: Own | undefined
}
type Held<Own> = Own & Folded & Told<Own>
const differ = (one: object, other: object) => unlike({ ...one }, { ...other }).length > 0
type Reads<Value> = readonly [said: string, read: (value: unknown) => Value]
type Fields<Own> = { readonly [Field in keyof Own]: Reads<Own[Field]> }
const partOf = (own: object, field: string) => (own as Record<string, unknown>)[field]
const fieldsOf = (fields: object) => Object.entries<Reads<unknown>>({ ...fields })
const each = <Own>(fields: Fields<Own>, valueOf: (field: string, said: string) => unknown) =>
  Object.fromEntries(fieldsOf(fields).map(([field, [said, read]]) => [field, read(valueOf(field, said))])) as Own
const ownOf = <Own>(fields: Fields<Own>, held: object) => each(fields, (field) => partOf(held, field))
function turnedPart(now: unknown, from: unknown, to: unknown): unknown {
  if (!Array.isArray(now)) return turned(asRecord(now), asRecord(from), asRecord(to))
  return listTurned<unknown>(now, from as unknown[], to as unknown[], JSON.stringify)
}
type Ways<Own, Went> = Partial<Folding<Own>> & Pace & { lying?: Lying<Own, Went> }
export abstract class SharedBySpace<Own extends object, Went = never> extends KeptByPath<Held<Own>, Own, Went> {
  protected readonly readers: boolean = false
  private readonly folding: Folding<Own>
  private readonly telling = new Map<string, Promise<void>>()
  private readonly refused = new Map<string, string>()
  constructor(
    key: KeyWith<'-buried'>,
    private readonly fields: Fields<Own>,
    { lying, ...ways }: Ways<Own, Went> = {},
  ) {
    const empty = ownOf(fields, {})
    const told = (one: Record<string, unknown>): Told<Own> => ({
      said: isRecord(one.said) ? one.said : one.sent === false ? {} : undefined,
      tried: isRecord(one.tried) ? ownOf(fields, one.tried) : one.sent === true ? ownOf(fields, one) : undefined,
    })
    super(
      key,
      (saved) => spacesOf(saved, (one) => ({ ...ownOf(fields, one), ...told(one) })),
      { ...empty, account: null, said: undefined, tried: undefined },
      lying,
      ways,
    )
    const same = (one: Own, other: Own) =>
      Object.keys(fields).every((field) => !differ(partOf(one, field) as object, partOf(other, field) as object))
    const fold = (theirs: Own, mine: Own, _: boolean, base = empty) =>
      each(fields, (field) => turnedPart(partOf(mine, field), partOf(base, field), partOf(theirs, field)))
    this.folding = { same, fold, ...ways }
  }
  protected heard(_root: string, said: Said): Partial<Own> {
    return each(this.fields, (_, name) => said[name])
  }
  protected body(own: Own, was: Said): Said {
    return { ...Object.fromEntries(fieldsOf(this.fields).map(([field, [said]]) => [said, partOf(own, field)])), was }
  }
  protected override alter(root: string, make: (held: Held<Own>) => Held<Own>): boolean {
    return super.alter(root, (held) => {
      const next = make(held)
      return { ...next, ...this.bare(next) }
    })
  }
  protected mine(root: string, make: (held: Own) => Partial<Own>): void {
    if (this.alter(root, (held) => ({ ...held, ...make(held) }))) this.soon(root)
  }
  async adopt(root: string, heard: object, account: string, readOnly = false): Promise<void> {
    const names = fieldsOf(this.fields).map(([, [said]]) => said)
    const said = Object.fromEntries(names.map((name) => [name, partOf(heard, name)]))
    if (names.some((name) => said[name] !== undefined) && this.met(root, said, account, readOnly)) await this.push(root)
  }
  settled(root: string, account: string): boolean {
    const held = untrack(() => this.held(root))
    return held.account === account && !!held.said && !this.owes(root, held)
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
    return ownOf(this.fields, held)
  }
  private with(root: string, held: Held<Own>, said: Said): Held<Own> {
    return { ...held, ...this.heard(root, said) }
  }
  private async tell(root: string): Promise<void> {
    const { fold } = this.folding
    const now = () => untrack(() => this.held(root))
    try {
      const { answered, reached, refreshed } = await import('./pushing')
      for (;;) {
        const { said: was, account, tried } = now()
        const way = this.owes(root, now()) ? reached(root, this.readers) : null
        if (!way || !was || account === null) return
        const own = this.bare(now())
        const question = (over: Said) => JSON.stringify([way.spaceId, account, own, over])
        if (this.refused.get(root) === question(was)) return
        this.alter(root, (held) => {
          const based = this.with(root, held, was)
          return { ...held, tried: this.bare(fold(held.tried ?? based, own, true, based)) }
        })
        const answer = await answered(way, this.body(own, was))
        if (!answer || now().account !== account) return
        if (answer === 'refused') {
          this.alter(root, (held) => ({ ...held, tried }))
          this.refused.set(root, question(was))
          continue
        }
        const { said, landed } = answer
        if (landed) {
          this.alter(root, (held) => ({ ...held, said, tried: undefined }))
          this.refused.set(root, question(said))
          if (!this.owes(root, now())) await refreshed()
        } else {
          this.met(root, said, account)
          if (!differ(said, was)) return
        }
      }
    } finally {
      this.telling.delete(root)
    }
  }
}
