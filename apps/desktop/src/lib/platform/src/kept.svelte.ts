import { untrack } from 'svelte'
import { type Folded, type Folding, meet, spacesOf, without } from './records'
import { forget, heardElsewhere, keep, parsed, storedText } from './stored'
import { afterQuiet, type Later, sentQuiet } from './timing'

interface Form<T> {
  read: (text: string | null) => unknown
  text: (value: T) => string | null
}
const JSON_FORM: Form<unknown> = { read: parsed, text: (value) => JSON.stringify(value) }
export const UNLESS_EMPTY: Form<readonly unknown[]> = {
  read: parsed,
  text: (list) => (list.length ? JSON.stringify(list) : null),
}
interface Ways<T> {
  heard?: (() => void) | undefined
  settling?: number | undefined
  form?: Form<T>
}
export class Kept<T> {
  private held = $state.raw<T>(undefined as T)
  private text: string | null
  private unwritten: ((value: T) => T)[] = []
  private readonly changed: () => void
  private readonly heard: (() => void) | undefined
  private readonly form: Form<T>
  constructor(
    private readonly key: string,
    private readonly read: (saved: unknown) => T,
    { heard, settling, form = JSON_FORM }: Ways<T> = {},
  ) {
    this.heard = heard
    this.form = form
    this.text = storedText(key)
    this.held = read(form.read(this.text))
    this.changed = settling ? afterQuiet(() => this.write(), settling) : () => this.write()
    heardElsewhere([key], () => this.reread())
  }
  get value(): T {
    return this.held
  }
  get now(): T {
    const text = storedText(this.key)
    return text === this.text ? untrack(() => this.held) : this.made(text)
  }
  reread(): void {
    const now = storedText(this.key)
    if (now === this.text) return
    this.text = now
    this.held = this.made(now)
    this.heard?.()
  }
  private made(text: string | null): T {
    return this.unwritten.reduce((value, make) => make(value), this.read(this.form.read(text)))
  }
  change(make: (value: T) => T): void {
    untrack(() => {
      const before = this.held
      const next = make(before)
      if (this.held !== before) throw new Error(`${this.key} was changed inside a change of it`)
      this.held = next
      this.unwritten.push(make)
      this.changed()
    })
  }
  private write(): void {
    this.reread()
    const text = this.form.text(this.held)
    if (text === null) forget(this.key)
    else if (text !== this.text && !keep(this.key, text)) return
    this.text = text
    this.unwritten = []
  }
}
export class KeptText<T> extends Kept<T> {
  constructor(key: string, read: (text: string | null) => T, text = (value: T) => value as string | null) {
    super(key, (saved) => read(saved as string | null), { form: { read: (saved) => saved, text } })
  }
}
export class KeptSwitch {
  private readonly kept: Kept<boolean>
  constructor(key: string, on: string, off: string, first = false) {
    this.kept = new KeptText(
      key,
      (text) => (first ? text !== off : text === on),
      (value) => (value ? on : off),
    )
  }
  get on(): boolean {
    return this.kept.value
  }
  set(on: boolean): void {
    this.kept.change(() => on)
  }
}
const alike = (one: unknown, other: unknown) => one === other || JSON.stringify(one) === JSON.stringify(other)
interface Pace {
  changed?: (() => void) | undefined
  saving?: number
  sending?: number
}
export abstract class KeptBySpace<T extends Folded> {
  private readonly keeping: Kept<Record<string, T>>
  private readonly changed: () => void
  private readonly sending: number
  private readonly waiting: Record<string, Later> = {}
  constructor(
    key: string,
    read: (saved: unknown) => Record<string, T>,
    private readonly empty: T,
    { changed = () => undefined, saving, sending = 0 }: Pace = {},
  ) {
    this.keeping = new Kept(key, read, { heard: changed, settling: saving })
    this.changed = changed
    this.sending = sending
  }
  protected abstract push(root: string): Promise<unknown>
  spaceMoved(from: string, to: string): void {
    if (from === to) return
    this.remake((spaces) => {
      const held = spaces[from]
      return held ? { ...without(spaces, from), [to]: held } : spaces
    })
  }
  forget(root: string): void {
    this.remake((spaces) => (root in spaces ? without(spaces, root) : spaces))
  }
  protected held(root: string): T {
    return this.keeping.value[root] ?? this.empty
  }
  protected alter(root: string, make: (held: T) => T): boolean {
    let altered = false
    this.remake((spaces) => {
      const held = spaces[root] ?? this.empty
      const next = make(held)
      altered = !alike(held, next)
      return altered ? { ...spaces, [root]: next } : spaces
    })
    return altered
  }
  protected soon(root: string): void {
    const push = () => void untrack(() => this.push(root))
    if (this.sending) (this.waiting[root] ??= sentQuiet(push, this.sending))()
    else push()
  }
  private remake(make: (spaces: Record<string, T>) => Record<string, T>): void {
    const before = untrack(() => this.keeping.value)
    this.keeping.change(make)
    if (untrack(() => this.keeping.value) !== before) this.changed()
  }
}
type Marked<Own> = Own & Folded & { sent: boolean }
export abstract class SharedBySpace<Own extends object> extends KeptBySpace<Marked<Own>> {
  private offering: Record<string, Promise<unknown>> = {}
  constructor(
    key: string,
    own: (one: Record<string, unknown>) => Own,
    empty: Own,
    private readonly folding: Folding<Own>,
    pace?: Pace,
  ) {
    super(
      key,
      (saved) => spacesOf(saved, (one) => ({ ...own(one), sent: one.sent !== false })),
      { ...empty, account: null, sent: true },
      pace,
    )
  }
  protected mine(root: string, make: (held: Own) => Partial<Own>): void {
    const altered = this.alter(root, (held) => {
      const next = { ...held, ...make(held) }
      return alike(held, next) ? held : { ...next, sent: false }
    })
    if (altered) this.soon(root)
  }
  protected meets(root: string, theirs: Partial<Own>, account: string, readOnly = false): boolean {
    let tell = false
    this.alter(root, (held) => {
      const met = meet(held, account, held, { ...held, ...theirs }, this.folding, readOnly)
      tell = met?.tell ?? false
      return { ...held, ...(met?.value ?? theirs), account, sent: !tell }
    })
    return tell
  }
  protected async offer(root: string): Promise<void> {
    this.offering[root] ??= untrack(() => this.push(root)).finally(() => {
      this.offering = without(this.offering, root)
    })
    await this.offering[root]
  }
  protected landed(root: string, sent: Own): void {
    this.alter(root, (held) => (this.folding.same(held, sent) ? { ...held, sent: true } : held))
  }
}
