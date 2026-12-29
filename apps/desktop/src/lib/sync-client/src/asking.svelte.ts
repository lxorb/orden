import { askSheet } from '@orden/contracts'
import { mount, untrack } from 'svelte'
import { door } from '@orden/markdown/door'
import type { Excerpt } from '@orden/sync-core'
import { message, overlays } from '../../ui-kit/src/api'
import { whenQuiet } from '../../platform/src/api'
import { workspace } from './ports'
import { back } from './resurrected.svelte'
import { returned } from './returned.svelte'
import type { SyncStore } from './store'
import { syncTrouble } from './trouble.svelte'
import { unsynced } from './unsynced.svelte'

export interface Side {
  device: string
  at: number
  excerpt: Excerpt
  plane?: string
  file?: { name: string; size: number; picture: string | null }
}
export interface Held {
  id: string
  path: string
  name: string
  mine: Side
  theirs: Side
}
export type HeldAnswer = 'mine' | 'theirs' | 'both'
export interface HeldNotes {
  readonly notes: readonly Held[]
  answer(id: string, answer: HeldAnswer): Promise<string | undefined>
}
export interface Resurrected {
  id: string
  name: string
  device: string
}
interface Unsynced {
  id: string
  name: string
}
export interface Returned {
  files: ReadonlyMap<string, string | null>
  unchanged: (files: Returned['files']) => Promise<string[]>
}
export interface EngineEvents {
  resurrected: Resurrected
  unsynced: Unsynced
  said: { words: string }
  file: { id: string; text: string }
  free: { id: string }
  placed: { moved: number }
  due: { space: string }
  folder: { gone: boolean }
  returned: Returned
}
export interface ForeignCopies {
  foreignCopies(): readonly { space: { id: string } }[]
  unsync(): Promise<number>
}
export interface Engine {
  held: HeldNotes
  store: Pick<SyncStore, 'read'>
  copies?: ForeignCopies
  on<T extends keyof EngineEvents>(type: T, listener: (event: EngineEvents[T]) => void): () => void
}
export const QUIET = 1500
class Asking {
  engine = $state.raw<Engine | null>(null)
  answering = $state<HeldAnswer | null>(null)
  wrong = $state<string | null>(null)
  private open = $state<string | null>(null)
  private clear = $state(true)
  private quiet = $state(true)
  private again = $state(0)
  private shut: string | null = null
  readonly held: readonly Held[] = $derived(this.engine?.held.notes ?? [])
  private readonly paths = $derived(new Set(this.held.map((note) => note.path)))
  private readonly here = $derived(
    this.held.find((note) => note.path === workspace().activePath && !workspace().locked(note.path)) ?? null,
  )
  readonly asked: Held | null = $derived(this.here?.id === this.open ? this.here : null)
  isHeld(path: string | null): boolean {
    return path !== null && this.paths.has(path)
  }
  connect(engine: Engine): () => void {
    this.engine = engine
    this.quiet = true
    const typing = whenQuiet(() => (this.quiet = true), QUIET)
    const typed = () => {
      if (this.quiet) this.quiet = false
      typing()
    }
    window.addEventListener('keydown', typed, true)
    this.clear = overlays.depth === 0
    const watching = overlays.watch(() => (this.clear = overlays.depth === 0))
    const heard = engine.on('resurrected', (event) => back.say(event))
    const unheard = engine.on('unsynced', (event) => unsynced.show(event.name))
    const troubled = engine.on('said', (event) => syncTrouble.say(event.words))
    const restored = engine.on('returned', (event) => returned.add(event))
    const watched = $effect.root(() => {
      $effect(() => {
        if (this.held.length) untrack(() => void Promise.all([sheet(), askSheet('sync-mark')]))
      })
      let was: string | null = null
      let asked = 0
      $effect(() => {
        const id = this.here?.id ?? null
        const ready = this.clear && this.quiet
        const again = this.again
        untrack(() => {
          this.looked(id, id !== was || again !== asked, ready)
          was = id
          asked = again
        })
      })
    })
    return () => {
      watched()
      heard()
      unheard()
      troubled()
      restored()
      returned.only()
      watching()
      typing.cancel()
      window.removeEventListener('keydown', typed, true)
      this.engine = null
      this.open = null
      this.shut = null
    }
  }
  private looked(id: string | null, fresh: boolean, ready: boolean) {
    if (fresh) {
      this.shut = null
      this.open = null
      this.wrong = null
    }
    if (id !== null && ready && this.open === null && this.shut !== id) this.open = id
  }
  dismiss() {
    this.shut = this.open
    this.open = null
    this.wrong = null
  }
  async revisit(note: Held) {
    this.again++
    await workspace().open(note.path)
  }
  async answer(note: Held, answer: HeldAnswer) {
    const engine = this.engine
    if (!engine || this.answering) return
    this.answering = answer
    this.wrong = null
    try {
      const copy = await engine.held.answer(note.id, answer)
      if (copy) {
        const root = workspace().rootHolding(note.path)
        const into = workspace().rootHolding(copy)
        workspace().copied(note.path, copy, root, into)
        workspace().copied(copy, note.path, into, root)
      }
      this.shut = note.id
      if (this.open === note.id) this.open = null
      if (answer === 'both' && copy) await workspace().openBehind(copy)
    } catch (error) {
      this.wrong = message(error, 'That did not work.')
    } finally {
      this.answering = null
    }
  }
}
const mounted = door(() =>
  import('./Diverged.svelte').then(({ default: Diverged }) => {
    mount(Diverged, { target: document.body })
  }),
)
function sheet(): Promise<void> {
  return mounted()
}
export const asking = new Asking()
