import { answer as answered, type Answer, type Base, cellValue, type Context, type Row, type View } from '@orden/bases'
import { untrack } from 'svelte'
import { guardedAt, rows as store } from '../../rows/src/api'
import { whenQuiet } from '../../platform/src/api'
import { followed, menu } from '../../ui-kit/src/api'
import { toneColour } from './chips'
import { columnsOf } from './columns'
import { contextFor } from './context'
import { day } from './day.svelte'
import { nowHere, todayHere } from './days'

export interface Source {
  scope: string | null
  load(): Promise<Base>
  change(edit: (base: Base) => Base | null): Promise<boolean>
  path?: string | null
  stranger?: boolean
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
export type BaseEdit = (base: Base, at: number) => Base
const SEARCH_QUIET = 160
const namesOf = (base: Base | null) => (base?.views ?? []).map((one) => one.name)
export class LiveView {
  base = $state.raw<Base | null>(null)
  #at = $state(0)
  typed = $state('')
  private searched = $state('')
  today = $state(todayHere())
  failed = $state(false)
  rows = $state.raw<readonly Row[]>([])
  builder = $state.raw<Builder | null>(null)
  refused = $state(0)
  private readonly stops: (() => void)[] = []
  private once = false
  private loads = 0
  private changing = 0
  private writing: Promise<unknown> = Promise.resolve()
  private readonly quiet = whenQuiet(() => (this.searched = this.typed.trim()), SEARCH_QUIET)
  fixed = $state(false)
  get writtenAt(): string | null {
    return this.source.path ?? null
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
    const scope = this.source.scope ?? undefined
    this.rows = store.shown(scope)
    this.stops.push(
      store.settled(() => {
        this.rows = store.shown(scope)
      }),
      $effect.root(() => {
        $effect(() => {
          const next = store.shown(scope)
          untrack(() => (this.rows = next))
        })
      }),
    )
    if (this.source.watch) this.stops.push(this.source.watch(() => void this.reload()))
    this.daily()
    void this.reload()
    return () => this.stop()
  }
  private stop() {
    for (const stop of this.stops.splice(0)) stop()
    this.quiet.cancel()
  }
  private daily() {
    this.stops.push(
      $effect.root(() => {
        $effect(() => {
          const today = day.today
          untrack(() => (this.today = today))
        })
      }),
    )
  }
  async reload() {
    const asked = ++this.loads
    try {
      const loaded = await this.source.load()
      if (asked !== this.loads || this.changing > 0) return
      const base = guardedAt(loaded, this.source.path ?? null, this.source.stranger)
      if (!base) throw new Error('refused')
      this.fixed = this.source.fixed?.() ?? false
      const shown = this.view && this.followed(this.at)
      this.base = base
      const named = this.source.view
      if (shown) {
        const at = shown()
        if (at < 0) menu.hide()
        else this.#at = at
      } else if (named !== undefined && !this.once) this.at = base.views.findIndex((one) => one.name === named)
      this.once = true
      if (this.at >= base.views.length) this.at = 0
      this.failed = false
    } catch {
      this.failed = true
    }
  }
  readonly view = $derived.by((): View | null => this.base?.views[this.at] ?? null)
  readonly context = $derived.by((): Context =>
    contextFor({
      rows: this.rows,
      today: this.today,
      now: nowHere(),
      this: this.source.self?.(),
      search: this.searched,
    }),
  )
  readonly answer = $derived.by((): Answer | null => {
    const base = this.base
    if (!base) return null
    try {
      return answered(base, this.at, this.rows, this.context)
    } catch {
      return null
    }
  })
  readonly locked = $derived(this.base?.orden.locked === true || this.view?.orden.locked === true)
  colourOf(row: Row): string | null {
    const base = this.base
    const expression = this.view?.orden.colour
    if (!base || !expression) return null
    const tone = cellValue(base, expression, row, this.context)
    return typeof tone === 'string' ? toneColour(tone) : null
  }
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
    this.base = next
    this.at = Math.max(0, Math.min(show ?? (kept < 0 ? this.#at : kept), next.views.length - 1))
    this.changing++
    const written = this.writing.then(() => this.source.change(step))
    this.writing = written.catch(() => false)
    try {
      return await written
    } finally {
      if (--this.changing === 0) void this.reload()
    }
  }
}
