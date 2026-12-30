import { untrack } from 'svelte'
import type { StoredKey } from './keys'
import { type Folded, without } from './records'
import { MOST_GONE, placed } from './space-paths'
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
class Cell<T> {
  value = $state.raw<T>() as T
  constructor(value: T) {
    this.value = value
  }
}
function apart<T>(make: () => T): T {
  let made: { of: T } | undefined
  $effect.root(() => {
    made = { of: make() }
  })()
  return made ? made.of : make()
}
export class Kept<T> {
  private readonly cell: Cell<T>
  private text: string | null
  private unwritten: ((value: T) => T)[] = []
  private readonly changed: () => void
  private readonly heard: (() => void) | undefined
  private readonly form: Form<T>
  constructor(
    private readonly key: StoredKey,
    private readonly read: (saved: unknown) => T,
    { heard, settling, form = JSON_FORM }: Ways<T> = {},
  ) {
    this.heard = heard
    this.form = form
    this.text = storedText(key)
    this.cell = apart(() => new Cell(read(form.read(this.text))))
    this.changed = settling ? afterQuiet(() => this.write(), settling) : () => this.write()
    heardElsewhere([key], () => this.reread())
  }
  private get held(): T {
    return this.cell.value
  }
  private set held(value: T) {
    this.cell.value = value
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
  constructor(key: StoredKey, read: (text: string | null) => T, text = (value: T) => value as string | null) {
    super(key, (saved) => read(saved as string | null), { form: { read: (saved) => saved, text } })
  }
}
export class KeptSwitch {
  private readonly kept: Kept<boolean>
  constructor(key: StoredKey, on: string, off: string, first = false) {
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
export interface Pace {
  changed?: (() => void) | undefined
  sending?: number
}
export abstract class KeptBySpace<T extends Folded> {
  private readonly keeping: Kept<Record<string, T>>
  private readonly changed: () => void
  private readonly sending: number
  private readonly waiting: Record<string, Later> = {}
  constructor(
    key: StoredKey,
    read: (saved: unknown) => Record<string, T>,
    private readonly empty: T,
    { changed = () => undefined, sending = 0 }: Pace = {},
  ) {
    this.keeping = new Kept(key, read, { heard: changed })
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
  forget(root: string, back?: string): void {
    if (back) this.spaceMoved(root, back)
    this.remake((spaces) => {
      const deleted = Object.keys(spaces).filter((one) => !placed(one))
      const going = [root, ...deleted.slice(0, -MOST_GONE)].filter((one) => one in spaces)
      return going.length ? Object.fromEntries(Object.entries(spaces).filter(([one]) => !going.includes(one))) : spaces
    })
  }
  protected held(root: string): T {
    return this.keeping.value[root] ?? this.empty
  }
  protected heldNow(root: string): T {
    return this.keeping.now[root] ?? this.empty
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
