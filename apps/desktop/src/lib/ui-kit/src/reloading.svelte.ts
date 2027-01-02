import { providePort } from '@orden/contracts'
import { door } from '@orden/markdown/door'
import { untrack } from 'svelte'
import { SvelteMap, SvelteSet } from 'svelte/reactivity'
import {
  CodeLate,
  codeInTime,
  fetchInTime,
  found,
  inTime,
  isNative,
  keep,
  log,
  reload,
  SILENT_AT_MOST,
  storedText,
  whenQuiet,
} from '../../platform/src/api'
import { holdKeys } from './caret'
import { each, hear, together } from './hear'
import { overlays } from './overlays'

const PRESSES = ['pointerdown', 'pointerup', 'pointercancel'] as const
const UNLOADED = ['dynamically imported module', 'Importing a module script failed', 'Unable to preload CSS']
function unloaded(error: unknown): boolean {
  return error instanceof CodeLate || (error instanceof Error && UNLOADED.some((one) => error.message.includes(one)))
}
let owned = false
function byOwner<T>(load: () => Promise<T>): Promise<T> {
  owned = true
  try {
    return load()
  } finally {
    owned = false
  }
}
async function missedAlive(error: unknown): Promise<void> {
  const answers = await fetchInTime(location.href).then(
    () => true,
    () => false,
  )
  if (answers) log('warn', `a part of the app did not load: ${String(error)}`)
}
const HANDS_OFF = 3000
const RELOADED_FOR = 'orden:reloaded-for'
const RELOADED = 'reloaded'
const HANDS = ['keydown', 'pointerdown', 'pointerup', 'pointercancel', 'pointermove', 'wheel'] as const
interface Missing {
  held: () => boolean
  settled: () => Promise<boolean>
  due: () => void
  offer: () => void
}
export function entryOf(markup: string): string | null {
  for (const [tag] of markup.matchAll(/<script\b[^>]*>/gi)) {
    if (!/\btype\s*=\s*["']?module\b/i.test(tag)) continue
    const source = /\bsrc\s*=\s*["']?([^"'\s>]+)/i.exec(tag)?.[1]
    if (source) return source
  }
  return null
}
export function verdict(running: string | null, served: string, reloadedFor: string | null): 'reload' | 'offer' {
  return served !== running && served !== reloadedFor ? 'reload' : 'offer'
}
async function answer(page: Missing): Promise<boolean> {
  const served = isNative ? entryRunning() : await entryServed()
  if (served === null) return false
  const demo = Boolean(document.documentElement.dataset.demo)
  const went = demo ? new URLSearchParams(location.search).get(RELOADED) : storedText(RELOADED_FOR)
  if (verdict(entryRunning(), served, went) === 'offer') page.offer()
  else if (demo) {
    const again = new URL(location.href)
    again.searchParams.set(RELOADED, served)
    location.replace(again.href)
  } else {
    page.due()
    do {
      await handsOff(page)
    } while (!(await page.settled()))
    keep(RELOADED_FOR, served)
    await reload()
  }
  return true
}
function inField(): boolean {
  const field = document.activeElement
  if (!field || field.closest('.cm-editor')) return false
  return field.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"])')
}
function handsOff(page: Missing): Promise<void> {
  return new Promise((done) => {
    const look = whenQuiet(() => {
      if (page.held() || overlays.depth > 0 || inField()) look()
      else {
        unheard()
        done()
      }
    }, HANDS_OFF)
    const hidden = () => {
      if (document.hidden) look.flush()
    }
    const unheard = together(
      hear(
        window,
        each(HANDS, () => look()),
        { capture: true, passive: true },
      ),
      hear(document, { visibilitychange: hidden }),
    )
    look()
    hidden()
  })
}
function entryRunning(): string | null {
  return document.querySelector('script[type="module"][src]')?.getAttribute('src') ?? null
}
async function entryServed(): Promise<string | null> {
  try {
    const page = await fetchInTime('/', { cache: 'no-store', headers: { accept: 'text/html' } })
    return page.ok ? entryOf(await page.text()) : null
  } catch {
    return null
  }
}
const SETTLING = { first: 250, most: 500 }
const AGAIN_BY_ITSELF = 60_000
const pause = (time: number) => new Promise<void>((go) => setTimeout(go, time))
interface Waiting {
  again: () => void
  asked: boolean
  told: boolean
  drop: (() => void) | undefined
}
interface Hearer {
  stop: (error: unknown) => void
  told: boolean
}
export const DROPPED = new DOMException('Something else was pressed, or the app starts again.', 'AbortError')
class Reloading {
  offered = $state(false)
  loose = $state(false)
  private due = $state(false)
  private tried = $state(false)
  private readonly strays = new SvelteSet<object>()
  private readonly pressedFor = new WeakSet()
  private leaving = false
  private settled: (() => Promise<boolean>) | null = null
  private judged: Promise<void> = Promise.resolve()
  private readonly waiting = new SvelteMap<object, Waiting>()
  private site = $state<'unasked' | 'asking' | 'answered' | 'silent'>('unasked')
  private pressed = false
  private clicked = false
  private readonly holders = new Set<() => boolean>()
  private readonly hearing = new Set<Hearer>()
  private readonly loads = new WeakMap<object, Promise<unknown>>()
  holds(busy: () => boolean): () => void {
    this.holders.add(busy)
    return () => this.holders.delete(busy)
  }
  get byHand(): boolean {
    return this.clicked && navigator.userActivation.isActive
  }
  get stuck(): boolean {
    return this.due || (this.offered && (this.tried || this.strays.size > 0))
  }
  get shown(): boolean {
    return this.loose || (this.offered && this.strays.size > 0)
  }
  failed(one: object, heard: boolean): void {
    if (heard) this.strays.delete(one)
    else this.strays.add(one)
    if (this.settled) this.missed(this.settled)
  }
  async own<T>(load: () => Promise<T>): Promise<T> {
    try {
      const one = await codeInTime(twice(() => byOwner(load))())
      this.strays.delete(load)
      return one
    } catch (error) {
      if (unloaded(error)) this.failed(load, false)
      if (error instanceof CodeLate) void error.comes.then((came) => came && this.strays.delete(load))
      throw error
    }
  }
  async lacks(error: unknown): Promise<boolean> {
    if (error !== DROPPED && !unloaded(error)) return false
    await inTime(this.judged, HANDS_OFF)
    if (this.due) await pause(SILENT_AT_MOST)
    return true
  }
  missing(key: object, again: () => void, asked = false, drop?: () => void, told = asked): void {
    if (told) this.loose = true
    if (drop && (this.due || this.leaving)) {
      drop()
      return
    }
    this.waiting.set(key, { again, asked, told, drop })
    if (!this.pressedFor.has(key)) return
    this.tried = true
    if (this.settled) this.missed(this.settled)
  }
  hearers(): Hearer[] {
    return [...this.hearing].filter((one) => !one.told)
  }
  tells(error: unknown, since: readonly Hearer[]): boolean {
    const now = this.hearers()
    for (const one of now) {
      one.told = true
      one.stop(error)
    }
    return now.length > 0 || since.some((one) => this.hearing.has(one))
  }
  heard<T>(load: () => Promise<T>, key: object = {}): Promise<T> {
    return new Promise<T>((go, stop) => {
      const hearer = { stop, told: false }
      this.hearing.add(hearer)
      const loading = (this.loads.get(key) as Promise<T> | undefined) ?? load().finally(() => this.loads.delete(key))
      this.loads.set(key, loading)
      void loading
        .finally(() => this.hearing.delete(hearer))
        .then((one) => {
          go(one)
          const late = this.waiting.get(key)
          this.waiting.delete(key)
          late?.again()
        }, stop)
    })
  }
  wanted<T>(load: () => Promise<T>, key: object): Promise<T> {
    const loading = this.heard(load, key)
    untrack(() => this.retry((one) => !one.asked && !!one.drop))
    return loading
  }
  dropped(key: object): void {
    const one = this.waiting.get(key)
    if (!one) return
    this.waiting.delete(key)
    one.drop?.()
    this.look()
  }
  private look(): void {
    this.loose = [...this.waiting.values()].some((left) => left.told)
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
    this.strays.delete(key)
    this.waiting.delete(key)
    this.pressedFor.delete(key)
    if (this.waiting.size) this.look()
    else this.forget()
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
    return together(
      hear(window, {
        'vite:preloadError': ({ payload }) => {
          if (!unloaded(payload)) return
          if (isNative) void missedAlive(payload)
          this.missed(settled)
        },
        unhandledrejection: (event) => {
          if (event.reason === DROPPED) event.preventDefault()
        },
        online: () => {
          if (!this.retry((one) => !one.asked) && this.site === 'silent') this.missed(settled)
        },
        offline: () => {
          this.offered = false
          if (this.site === 'answered') this.site = 'unasked'
        },
      }),
      hear(
        window,
        {
          ...each(PRESSES, ({ type }) => (this.pressed = type === 'pointerdown')),
          ...each(['click', 'keydown'], ({ type }) => (this.clicked = type === 'click')),
        },
        {
          capture: true,
          passive: true,
        },
      ),
    )
  }
  private missed(settled: () => Promise<boolean>): void {
    if (this.site === 'asking' || this.site === 'answered') return
    this.site = 'asking'
    this.judged = new Promise((told) => {
      void answer({
        held: () => this.pressed || this.holding(),
        settled,
        due: () => {
          this.due = true
          this.giveUp()
          told()
        },
        offer: () => (this.offered = true),
      }).then((heard) => {
        this.site = heard ? 'answered' : 'silent'
        told()
      })
    })
  }
}
export const reloading = new Reloading()
const twice = <T>(load: () => Promise<T>) => door(load, unloaded)
function withdrawable<T>(coming: Promise<T>, typed = false): Promise<T> {
  let uncover = (): void => undefined
  const release = typed ? holdKeys() : undefined
  const withdrawn = new Promise<never>((_, stop) => {
    uncover = overlays.show(() => stop(DROPPED), undefined, null)
  })
  return Promise.race([coming, withdrawn]).finally(() => {
    uncover()
    release?.()
  })
}
let press: object = {}
providePort('shell.part', async (load, asked) => {
  if (owned) return load()
  const key = {}
  const hearers = reloading.hearers()
  if (asked) {
    reloading.dropped(press)
    press = key
  }
  const told = asked || reloading.byHand
  const tries = twice(load)
  const fetch = () => (asked ? reloading.wanted(tries, key) : codeInTime(tries()))
  let missed = false
  const ended = () => {
    if (missed) reloading.arrived(key)
  }
  for (;;)
    try {
      const loaded = await (asked && !load.here ? withdrawable(fetch(), load.typed) : fetch())
      ended()
      return loaded
    } catch (error) {
      if (!unloaded(error)) {
        ended()
        throw error
      }
      missed = true
      if (!asked) reloading.failed(key, reloading.tells(error, hearers))
      const again = new Promise<void>((go, stop) => {
        const drop = () => stop(DROPPED)
        if (asked && key !== press) drop()
        else reloading.missing(key, go, asked, drop, told)
      })
      const comes = error instanceof CodeLate ? [error.comes] : []
      await (asked ? again : Promise.race([again, pause(AGAIN_BY_ITSELF), ...comes]))
    }
})
