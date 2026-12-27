import { providePort } from '@orden/contracts'
import { door } from '@orden/markdown/door'
import { SvelteMap, SvelteSet } from 'svelte/reactivity'
import { found, isNative, log, reload } from '../../platform/src/api'
import { each, hear, together } from './hear'
import { overlays } from './overlays'

const PRESSES = ['pointerdown', 'pointerup', 'pointercancel'] as const
const UNLOADED = ['dynamically imported module', 'Importing a module script failed', 'Unable to preload CSS']
function unloaded(error: unknown): boolean {
  return error instanceof Error && UNLOADED.some((one) => error.message.includes(one))
}
async function missedAlive(error: unknown): Promise<void> {
  const answers = await fetch(location.href).then(
    () => true,
    () => false,
  )
  if (answers) log('warn', `a part of the app did not load: ${String(error)}`)
}
const SETTLING = { first: 250, most: 500 }
const AGAIN_BY_ITSELF = 60_000
const pause = (time: number) => new Promise<void>((go) => setTimeout(go, time))
interface Waiting {
  again: () => void
  asked: boolean
  drop: (() => void) | undefined
}
export const DROPPED = new DOMException('Something else was pressed, or the app starts again.', 'AbortError')
class Reloading {
  offered = $state(false)
  loose = $state(false)
  private due = $state(false)
  private tried = $state(false)
  private readonly strays = new SvelteSet<unknown>()
  private readonly pressedFor = new WeakSet()
  private leaving = false
  private settled: (() => Promise<boolean>) | null = null
  private readonly waiting = new SvelteMap<object, Waiting>()
  private site = $state<'unasked' | 'asking' | 'answered' | 'silent'>('unasked')
  private wanted = $state(false)
  private pressed = false
  private readonly holders = new Set<() => boolean>()
  holds(busy: () => boolean): () => void {
    this.holders.add(busy)
    return () => this.holders.delete(busy)
  }
  get stuck(): boolean {
    return this.due || (this.offered && (this.tried || this.strays.size > 0))
  }
  get shown(): boolean {
    return this.loose || ((this.offered || (this.wanted && this.site === 'silent')) && this.strays.size > 0)
  }
  knows(error: unknown): boolean {
    this.strays.delete(error)
    return unloaded(error)
  }
  missing(key: object, again: () => void, asked = false, drop?: () => void): void {
    if (asked) this.loose = true
    if (drop && (this.due || this.leaving)) {
      drop()
      return
    }
    this.waiting.set(key, { again, asked, drop })
    if (!this.pressedFor.has(key)) return
    this.tried = true
    if (this.settled) void this.missed(this.settled)
  }
  dropped(key: object): void {
    const one = this.waiting.get(key)
    if (!one) return
    this.waiting.delete(key)
    one.drop?.()
    this.loose = [...this.waiting.values()].some((left) => left.asked)
  }
  private giveUp(): void {
    for (const [key, one] of [...this.waiting]) {
      if (!one.drop) continue
      this.waiting.delete(key)
      if (one.asked) one.drop()
      else one.again()
    }
  }
  arrived(key: object): void {
    this.waiting.delete(key)
    this.pressedFor.delete(key)
    if (!this.waiting.size) this.forget()
  }
  again(): void {
    if (this.stuck) void this.leave()
    else {
      this.forget()
      for (const key of this.waiting.keys()) this.pressedFor.add(key)
      this.retry(() => true)
    }
  }
  private forget(): void {
    this.tried = false
    this.loose = false
    this.strays.clear()
    this.offered = false
    if (this.site !== 'asking') this.site = 'unasked'
    this.wanted = false
  }
  private retry(which: (one: Waiting) => boolean): boolean {
    const going = [...this.waiting].filter(([, one]) => which(one))
    for (const [key] of going) this.waiting.delete(key)
    for (const [, one] of going) one.again()
    return going.length > 0
  }
  async leave(): Promise<void> {
    if (this.leaving) return
    this.leaving = true
    this.giveUp()
    await found(async () => (!this.holding() && (!this.settled || (await this.settled()))) || null, { waits: SETTLING })
    await reload()
  }
  private holding(): boolean {
    return [...this.holders].some((one) => one())
  }
  watch(settled: () => Promise<boolean>): () => void {
    this.settled = settled
    const ask = () => void this.missed(settled)
    return together(
      hear(window, {
        'vite:preloadError': ({ payload }) => {
          if (!unloaded(payload)) return
          if (isNative) void missedAlive(payload)
          this.strays.add(payload)
          ask()
        },
        unhandledrejection: (event) => {
          if (event.reason === DROPPED) event.preventDefault()
          else if (unloaded(event.reason)) this.wanted = true
        },
        online: () => {
          if (!this.retry((one) => !one.asked) && this.site === 'silent') ask()
        },
        offline: () => {
          this.offered = false
          if (this.site === 'answered') this.site = 'unasked'
        },
      }),
      hear(
        window,
        each(PRESSES, ({ type }) => (this.pressed = type === 'pointerdown')),
        {
          capture: true,
          passive: true,
        },
      ),
    )
  }
  private async missed(settled: () => Promise<boolean>): Promise<void> {
    if (this.site === 'asking' || this.site === 'answered') return
    this.site = 'asking'
    try {
      const { answer } = await import('./reload-when')
      const heard = await answer({
        held: () => this.pressed || this.holding(),
        settled,
        due: () => {
          this.due = true
          this.giveUp()
        },
        offer: () => (this.offered = true),
      })
      this.site = heard ? 'answered' : 'silent'
    } catch {
      this.site = 'answered'
      this.offered = true
    }
  }
}
export const reloading = new Reloading()
function withdrawable<T>(coming: Promise<T>): Promise<T> {
  let uncover = (): void => undefined
  const withdrawn = new Promise<never>((_, stop) => {
    uncover = overlays.show(() => stop(DROPPED), undefined, null)
  })
  return Promise.race([coming, withdrawn]).finally(uncover)
}
let press: object = {}
providePort('shell.part', async (load, asked) => {
  const key = {}
  if (asked) {
    reloading.dropped(press)
    press = key
  }
  const fetch = door(load, (error) => reloading.knows(error))
  for (let missed = false; ; missed = true)
    try {
      const loaded = await (asked && !load.here ? withdrawable(fetch()) : fetch())
      if (missed) reloading.arrived(key)
      return loaded
    } catch (error) {
      if (!unloaded(error)) throw error
      if (asked) reloading.knows(error)
      const again = new Promise<void>((go, stop) => {
        const drop = () => stop(DROPPED)
        if (asked && key !== press) drop()
        else reloading.missing(key, go, asked, drop)
      })
      await (asked ? again : Promise.race([again, pause(AGAIN_BY_ITSELF)]))
      reloading.knows(error)
    }
})
