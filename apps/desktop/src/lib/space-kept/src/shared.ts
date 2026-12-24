import { untrack } from 'svelte'
import { unlike } from '@orden/contracts'
import { type Folded, type Folding, isRecord, meet, type Pace, spacesOf } from '../../platform/src/api'
import { KeptByPath, type Lying } from './by-path'
import type { By, Calls, Said } from './pushing'

interface Told<Own> {
  sent: boolean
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
      sent: one.sent !== false,
      said: isRecord(one.said) ? one.said : undefined,
      tried: isRecord(one.tried) ? own(one.tried) : undefined,
    })
    super(
      key,
      (saved) => spacesOf(saved, (one) => ({ ...own(one), ...told(one) })),
      { ...empty, account: null, sent: true, said: undefined, tried: undefined },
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
    const altered = this.alter(root, (held) => {
      const next = { ...held, ...make(held) }
      return differ(held, next) ? { ...next, sent: false } : held
    })
    if (altered) this.soon(root)
  }
  protected async meets(root: string, said: Said, account: string, readOnly = false): Promise<void> {
    if (this.met(root, said, account, readOnly)) await this.push(root)
  }
  protected push(root: string): Promise<void> {
    const telling = this.telling.get(root) ?? this.tell(root)
    this.telling.set(root, telling)
    return telling
  }
  private met(root: string, said: Said, account: string, readOnly = false): boolean {
    let tell = false
    this.alter(root, (held) => {
      const theirs = this.with(root, held, said)
      const { fold } = this.folding
      const based = held.account === account && held.said ? this.with(root, held, held.said) : undefined
      const base = based && held.tried ? fold(based, held.tried, true, held) : based
      const met = meet<Own>(held, account, held, theirs, this.folding, readOnly, base)
      tell = met?.tell ?? false
      const tried = tell && based && held.tried ? this.bare(fold(theirs, held.tried, true, based)) : undefined
      return { ...held, ...(met?.value ?? theirs), account, sent: !tell, said, tried }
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
        const { sent, said: was, account } = now()
        const way = sent || !was ? null : reached(root, this.readers)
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
          this.alter(root, (held) => {
            const kept = same(held, own) && same(this.with(root, held, said), own)
            return { ...held, said, tried: undefined, sent: kept }
          })
          if (now().sent) await refreshed()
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
