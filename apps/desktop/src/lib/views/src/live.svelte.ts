import { type Into, unawaited } from '@orden/contracts'
import {
  answer as answered,
  type Answer,
  type Base,
  cellValue,
  type Context,
  type Row,
  type Value,
  type View,
} from '@orden/bases'
import { linkContext } from '@orden/bases/links'
import { guardedAt, rows as store } from '../../rows/src/api'
import { whenQuiet, quietly, tried } from '../../platform/src/api'
import { followed, menu } from '../../ui-kit/src/api'
import { toneColour } from './chips'
import { columnsOf, holdsOf, knownProperties } from './columns'
import { contextFor } from './context'
import { day } from './day.svelte'
import { nowHere } from './days'

export interface Source {
  scope: string | null
  load(): Promise<Base>
  change(edit: (base: Base) => Base | null): Promise<boolean>
  from: Into
  fixed?: () => boolean
  self?: () => Row | undefined
  view?: string | undefined
  watch?: (changed: () => void) => () => void
  shown?: () => Shown | undefined
  keep?: (shown: Shown) => void
}
export interface Shown {
  at: number
  typed: string
}
export type Builder =
  | { kind: 'colour' | 'automations' }
  | { kind: 'rollup' | 'button' | 'formula'; column?: string }
  | { kind: 'options' | 'name'; column: string }
export type Panel = Builder | 'filter' | 'sort' | 'settings' | 'chip-filter' | 'chip-sort'
export type BaseEdit = (base: Base, at: number) => Base
const SEARCH_QUIET = 160
const namesOf = (base: Base | null) => (base?.views ?? []).map((one) => one.name)
export class LiveView {
  private held = $state.raw<Base | null>(null)
  readonly base = $derived.by((): Base | null => this.held && guardedAt(this.held, this.writtenAt))
  #at = $state(0)
  typed = $state('')
  private searched = $state('')
  private told = $state(0)
  private unread = $state(false)
  readonly failed = $derived(this.unread || (this.held !== null && this.base === null))
  panel = $state.raw<Panel | null>(null)
  refused = $state(0)
  private readonly stops: (() => void)[] = []
  private once = false
  private loads = 0
  private changing = 0
  private writing: Promise<unknown> = Promise.resolve()
  private readonly quiet = whenQuiet(() => (this.searched = this.typed.trim()), SEARCH_QUIET)
  fixed = $state(false)
  get writtenAt(): Into {
    return this.source.from
  }
  constructor(private readonly source: Source) {
    const shown = source.shown?.()
    if (shown) {
      this.#at = shown.at
      this.typed = shown.typed
      this.searched = shown.typed.trim()
      this.once = true
    }
  }
  get at(): number {
    return this.#at
  }
  set at(at: number) {
    if (at < 0) return
    this.#at = at
    this.kept()
  }
  followed(at: number): () => number {
    const now = followed(namesOf(this.base), at)
    return () => now(namesOf(this.base))
  }
  private kept() {
    this.source.keep?.({ at: this.#at, typed: this.typed })
  }
  start(): () => void {
    this.stops.push(store.settled(() => this.told++))
    this.told++
    if (this.source.watch) this.stops.push(this.source.watch(() => void this.reload()))
    void this.reload()
    return () => this.stop()
  }
  private stop() {
    for (const stop of this.stops.splice(0)) stop()
    this.quiet.cancel()
  }
  async reload() {
    const asked = ++this.loads
    try {
      const base = await this.source.load()
      if (asked !== this.loads || this.changing > 0) return
      this.fixed = this.source.fixed?.() ?? false
      const shown = this.view && this.followed(this.at)
      this.held = base
      const named = this.source.view
      if (shown) {
        const at = shown()
        if (at < 0) menu.hide()
        else this.#at = at
      } else if (named !== undefined && !this.once) this.at = base.views.findIndex((one) => one.name === named)
      this.once = true
      if (this.at >= base.views.length) this.at = 0
      this.unread = false
    } catch (error: unknown) {
      quietly(error)
      this.unread = true
    }
  }
  readonly rows = $derived.by((): readonly Row[] => {
    const { scope } = this.source
    return this.told === 0 || scope === null ? [] : store.shown(scope)
  })
  get today(): string {
    return day.today
  }
  readonly view = $derived.by((): View | null => this.base?.views[this.at] ?? null)
  private readonly links = $derived(linkContext(this.rows))
  readonly context = $derived.by((): Context =>
    contextFor({
      rows: this.rows,
      links: this.links,
      today: this.today,
      now: nowHere(),
      this: this.source.self?.(),
      search: this.searched,
    }),
  )
  readonly answer = $derived.by((): Answer | null => {
    const base = this.base
    if (!base) return null
    return tried(() => answered(base, this.at, this.rows, this.context))
  })
  readonly locked = $derived(this.base?.orden.locked === true || this.view?.orden.locked === true)
  colourOf(row: Row): string | null {
    const expression = this.view?.orden.colour
    const tone = expression && this.value(row, expression)
    return typeof tone === 'string' ? toneColour(tone) : null
  }
  readonly value = (row: Row, property: string): Value =>
    this.base ? cellValue(this.base, property, row, this.context) : null
  readonly kinds = $derived(this.view?.orden.rows ?? 'notes')
  readonly properties = $derived.by((): string[] =>
    this.base ? knownProperties(this.base, this.kinds, this.rows) : [],
  )
  firstProperty(ofTasks: string): string {
    if (this.kinds !== 'notes') return ofTasks
    return this.properties.find((one) => one.startsWith('note.')) ?? 'file.name'
  }
  readonly holds = $derived(this.base ? holdsOf(this.base, this.rows) : undefined)
  readonly columns = $derived.by((): string[] => (this.base ? columnsOf(this.base, this.at, this.rows) : []))
  search(words: string) {
    this.typed = words
    this.kept()
    if (!words.trim()) {
      this.quiet.cancel()
      this.searched = ''
    } else this.quiet()
  }
  async change(edit: BaseEdit, at = this.#at, show?: number): Promise<boolean> {
    const base = this.base
    if (!base) return false
    const place = followed(namesOf(base), at)
    const step = (now: Base) => {
      const here = place(namesOf(now))
      return here === -1 ? null : edit(now, here)
    }
    const next = step(base)
    if (!next) return false
    const kept = next.views.findIndex((one) => one === this.view)
    this.held = next
    this.at = Math.max(0, Math.min(show ?? (kept < 0 ? this.#at : kept), next.views.length - 1))
    this.changing++
    const written = this.writing.then(() => this.source.change(step))
    this.writing = written.catch(quietly)
    try {
      return await written
    } finally {
      if (--this.changing === 0) unawaited(this.reload())
    }
  }
}
