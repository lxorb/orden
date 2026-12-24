import { forget, amend, Kept, type KeyFor, stored, storedText } from '../../platform/src/api'
import type { Box } from './layout'
import { type Keyed, lastingKeys } from './tab-keys'

const KEY = 'orden:overview-places'
const WINDOWS = 'orden:overview-windows-2'
const WINDOWS_BEFORE = 'orden:overview-windows'
const HAND = 'orden:overview-by-hand'
export function readPlaces(value: unknown): Record<string, Box> {
  if (typeof value !== 'object' || value === null) return {}
  const out: Record<string, Box> = {}
  for (const [key, one] of Object.entries(value as Record<string, unknown>)) {
    if (typeof one !== 'object' || one === null) continue
    const { x, y, w, h } = one as Record<string, unknown>
    const numbers = [x, y, w, h]
    if (numbers.every((n) => typeof n === 'number' && Number.isFinite(n))) {
      out[key] = { x: x as number, y: y as number, w: w as number, h: h as number }
    }
  }
  return out
}
export const showsAllAtFirst = (said: string | null): boolean => said === 'all'
type Key = typeof KEY | typeof WINDOWS | typeof HAND
const scoped = (key: Key, slot: number): Key | KeyFor<Key> => (slot === 0 ? key : `${key}:${slot}`)
const boxesOf = (key: Key, slot: number) =>
  new Kept(scoped(key, slot), (saved) => readPlaces(saved === null && slot ? stored(key) : saved))
export function upgradeWindows() {
  if (storedText(WINDOWS_BEFORE) === null) return
  const before = readPlaces(stored(WINDOWS_BEFORE))
  const left = Object.entries(before).filter(([name]) => !name.startsWith('web:~'))
  boxesOf(WINDOWS, 0).change((held) => ({ ...Object.fromEntries(left), ...held }))
  forget(WINDOWS_BEFORE)
}
class Places {
  private slot = 0
  private spaces = $state.raw(boxesOf(KEY, 0))
  private written = boxesOf(WINDOWS, 0)
  private put = $state.raw<Record<string, Box>>({})
  private hand = storedText(HAND) !== null
  own(slot: number) {
    if (slot === this.slot) return
    this.slot = slot
    this.spaces = boxesOf(KEY, slot)
    this.written = boxesOf(WINDOWS, slot)
    this.put = {}
    this.hand = storedText(scoped(HAND, slot)) !== null
  }
  get byHand(): boolean {
    return this.hand || Object.keys(this.put).length > 0
  }
  get windows(): Readonly<Record<string, Box>> {
    return this.put
  }
  recall(tabs: readonly Keyed[]) {
    this.written.reread()
    const written = this.written.value
    const names = lastingKeys(tabs)
    const next = { ...this.put }
    for (const tab of tabs) {
      const box = written[names.get(tab.id) ?? '']
      if (box && !next[tab.id]) next[tab.id] = box
    }
    this.put = next
  }
  keepWindows(lying: Readonly<Record<string, Box>>, tabs: readonly Keyed[]) {
    const open = new Set(tabs.map((one) => one.id))
    const next: Record<string, Box> = {}
    for (const [id, box] of Object.entries({ ...this.put, ...lying }))
      if (open.has(id)) next[id] = { x: box.x, y: box.y, w: box.w, h: box.h }
    this.put = next
    const names = lastingKeys(tabs)
    const written: Record<string, Box> = {}
    for (const [id, box] of Object.entries(next)) {
      const name = names.get(id)
      if (name) written[name] = box
    }
    this.written.change(() => written)
  }
  forgetWindow(id: string, tabs: readonly Keyed[]) {
    this.put = Object.fromEntries(Object.entries(this.put).filter(([one]) => one !== id))
    this.keepWindows({}, tabs)
  }
  tidy(arranged: Readonly<Record<string, Box>> = {}) {
    this.put = {}
    this.hand = false
    forget(scoped(HAND, this.slot))
    this.spaces.change(() => ({ ...arranged }))
    this.written.change(() => ({}))
  }
  arrange(more: Readonly<Record<string, Box>>) {
    if (Object.keys(more).length) this.spaces.change((held) => ({ ...held, ...more }))
  }
  moved(more: Readonly<Record<string, Box>>) {
    this.arrange(more)
    this.hand = true
    amend(scoped(HAND, this.slot), () => true)
  }
  every(): Readonly<Record<string, Box>> {
    return this.spaces.value
  }
  at(space: string): Box | null {
    return this.spaces.value[space] ?? null
  }
}
export const places = new Places()
