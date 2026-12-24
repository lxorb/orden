import { untrack } from 'svelte'
import { on } from 'svelte/events'
import { askSheet, type SheetId } from '@orden/contracts'

export const LINGER = 6000
interface Told<T> {
  readonly what: T
  readonly ms?: number | undefined
  drawn: boolean
}
interface Stands<T> {
  readonly ms?: number
  readonly on?: SheetId
  readonly stands?: (what: T) => boolean
}
export class Standing<T> {
  private told = $state.raw<readonly Told<T>[]>([])
  constructor(private readonly how: Stands<T> = {}) {}
  private get first(): Told<T> | null {
    return this.told.find(({ what }) => this.how.stands?.(what) !== false) ?? null
  }
  get now(): T | null {
    return this.first?.what ?? null
  }
  say(what: T, ms?: number) {
    const undrawn = untrack(() => this.told).filter((one) => !one.drawn && one.what !== what)
    this.put([...undrawn, { what, ms, drawn: false }])
  }
  only(...whats: T[]) {
    this.put(whats.map((what) => ({ what, drawn: false })))
  }
  pass() {
    this.keep((one) => !one.drawn)
  }
  dismiss() {
    this.drop(untrack(() => this.first))
  }
  private put(told: readonly Told<T>[]) {
    this.told = told
    if (told.length && this.how.on) void askSheet(this.how.on)
  }
  private keep(stays: (one: Told<T>) => boolean) {
    const told = untrack(() => this.told)
    if (!told.every(stays)) this.told = told.filter(stays)
  }
  private drop(gone: Told<T> | null) {
    this.keep((one) => one !== gone)
  }
  readonly card = (card: HTMLElement) => {
    const held = $state({ pointer: false, keys: false })
    const heard = new AbortController()
    const { signal } = heard
    on(card, 'pointerenter', () => (held.pointer = true), { signal })
    on(card, 'pointerleave', () => (held.pointer = false), { signal })
    on(card, 'focusin', () => (held.keys = true), { signal })
    on(card, 'focusout', ({ relatedTarget: to }) => (held.keys = to instanceof Node && card.contains(to)), { signal })
    $effect(() => {
      const one = this.first
      if (!one) return
      one.drawn = true
      if (held.pointer || held.keys) return
      const timer = setTimeout(() => this.drop(one), one.ms ?? this.how.ms ?? LINGER)
      return () => clearTimeout(timer)
    })
    return () => heard.abort()
  }
}
export const notice = new Standing<string>({ on: 'undo-toast' })
