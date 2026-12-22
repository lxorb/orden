import { defaultKeyFor, type EditorView, type KeyOverrides, setShortcutKeys } from '@orden/editor'
import { AccountOwed, type AccountSettings } from '../../accounts/src/api'
import { tapOf } from '../../double-tap/src/api'
import {
  currentPlatform,
  type Keystroke,
  matchesCombination,
  parseCombination,
  sameCombination,
  showCombination,
  viewport,
  watchLayout,
} from '../../ui-kit/src/api'
import { knownPreset, type PresetId, presetKeys } from './preset-ids'
import type { Preset } from './presets'
import { without, isRecord, heardElsewhere, keep, keepJson, stored, storedText, isNative } from '../../platform/src/api'
import {
  type AppContext,
  BROWSER_KEYS,
  BY_ID,
  DICTATION_TAPS,
  FIXED_ENTRIES,
  offeredHere,
  ran,
  SHORTCUTS,
  type Shortcut,
  SYSTEM_KEYS,
  BORROWED_KEYS,
} from './registry'
import { saveFront } from '../../save-place/src/api'

export { CATEGORIES, type Category, SHORTCUTS, type Shortcut } from './registry'
const STORAGE_KEY = 'orden:shortcuts'
const WRITE_CHORD = 'Mod-s'
const PRESET_KEY = 'orden:preset'
const OWED_KEY = 'orden:shortcuts-owed'
const MOST_OVERRIDES = 200
const NAMED_KEY = /^[A-Z][A-Za-z0-9]*$/
const PRINTED_ELSEWHERE = /^[^\s!-~]{1,4}$/u
const printed = (key: string) => key.length === 1 || PRINTED_ELSEWHERE.test(key)
const namesAKey = (key: string) => printed(key) || NAMED_KEY.test(key)
const TYPING_KEYS: ReadonlySet<string> = new Set([
  'Enter',
  'Tab',
  'Backspace',
  'Delete',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
])
class Shortcuts {
  overrides = $state<KeyOverrides>({})
  preset = $state<PresetId>('default')
  readonly platform = currentPlatform()
  restore() {
    this.unkept = false
    this.overrides = usable(stored(STORAGE_KEY))
    this.preset = knownPreset(storedText(PRESET_KEY)) ?? (Object.keys(this.overrides).length ? 'custom' : 'default')
    for (const view of this.views) setShortcutKeys(view, this.overrides)
  }
  private unkept = false
  private get written(): KeyOverrides {
    const held = stored(STORAGE_KEY)
    return held === null || this.unkept ? this.overrides : usable(held)
  }
  choose(preset: Pick<Preset, 'id' | 'keys' | 'mac'>) {
    this.preset = preset.id
    this.overrides = presetKeys(preset, this.platform)
    this.settle()
  }
  keyFor(id: string): string | null {
    const chosen = this.overrides[id]
    if (chosen !== undefined) return chosen
    const entry = BY_ID.get(id)
    return entry ? defaultKeyFor(entry, this.platform) : null
  }
  defaultFor(id: string): string | null {
    const entry = BY_ID.get(id)
    return entry ? defaultKeyFor(entry, this.platform) : null
  }
  changed(id: string): boolean {
    return id in this.overrides && this.overrides[id] !== this.defaultFor(id)
  }
  shownAt(id: string): string {
    const other = BY_ID.get(id)?.shows
    return other && !this.overrides[id] && this.keyFor(other) ? other : id
  }
  hint(id: string): string | undefined {
    const key = this.keyFor(this.shownAt(id))
    return key ? showCombination(key, this.platform) : undefined
  }
  keys(id: string): string | undefined {
    const entry = BY_ID.get(id)
    return entry && !viewport.touch && offeredHere(entry) ? this.hint(id) : undefined
  }
  tip(label: string | (() => string), id: string | null = null): (node: HTMLElement) => () => void {
    const said = typeof label === 'string' ? () => label : label
    return (node) => {
      owned.add(node)
      const keys = id ? parseCombination(this.keyFor(this.shownAt(id)) ?? '', this.platform) : null
      if (keys) node.setAttribute('aria-keyshortcuts', ariaKeys(keys))
      let off: (() => void) | undefined
      let gone = false
      const wake = (event: Event) => {
        stop()
        void import('../../keytip/src/api').then((one) => {
          if (!gone) off = one.follow(node, said, () => (id ? this.hint(id) : undefined), event)
        })
      }
      const stop = () => {
        node.removeEventListener('pointerenter', wake)
        node.removeEventListener('focusin', wake)
      }
      node.addEventListener('pointerenter', wake)
      node.addEventListener('focusin', wake)
      return () => {
        gone = true
        owned.delete(node)
        stop()
        off?.()
      }
    }
  }

  conflicts(id: string, key: string): Shortcut[] {
    if (!key) return []
    const row = BY_ID.get(id)
    const places = row?.contextual ? placesOf(id) : null
    return SHORTCUTS.filter((one) => {
      if (one.id === id || one.scope === 'fixed') return false
      if (row && (goesWith(one, row) || goesWith(row, one))) return false
      if (!one.contextual !== !places) return false
      if (places && !placesOf(one.id).some((place) => places.includes(place))) return false
      const held = this.keyFor(one.id)
      return !!held && sameCombination(held, key, this.platform)
    })
  }
  fixedHolder(key: string): Shortcut | undefined {
    if (!key) return undefined
    return FIXED_ENTRIES.find((one) => {
      const held = defaultKeyFor(one, this.platform)
      return !!held && sameCombination(held, key, this.platform)
    })
  }
  warning(key: string | null): string | null {
    if (!key) return null
    const taken = (list: string[]) => list.some((one) => sameCombination(one, key, this.platform))
    if (taken(SYSTEM_KEYS[this.platform])) return 'Your system takes this key before the app sees it.'
    const said = key.trim().toLowerCase().split(/\s+/).join(' ')
    if (DICTATION_TAPS[this.platform].some((one) => one.toLowerCase() === said))
      return 'macOS can start dictation with this key too.'
    if (!isNative && taken(BROWSER_KEYS)) return 'Your browser takes this key before the app sees it.'
    return null
  }
  refuse(key: string, row?: string): string | null {
    const combination = parseCombination(key, this.platform)
    if (!combination) return 'That is not a key combination.'
    if (combination.meta && this.platform !== 'mac') return 'That is not a key combination.'
    if (!namesAKey(combination.key) && !tapOf(key, this.platform)) {
      return 'That is not a key combination.'
    }
    const bare = !combination.ctrl && !combination.meta && !combination.alt
    const typed = printed(combination.key) || TYPING_KEYS.has(combination.key)
    if (bare && typed && !this.inAList(row) && !this.ownKey(row, key)) {
      return this.platform === 'mac' ? 'Hold ⌃, ⌥ or ⌘ as well.' : 'Hold Ctrl or Alt as well.'
    }
    const fixed = this.fixedHolder(key)
    if (fixed && !this.inAList(row) && !this.ownKey(row, key)) {
      return `${showCombination(key, this.platform)} already runs ${fixed.label()}.`
    }
    return null
  }
  private ownKey(row: string | undefined, key: string): boolean {
    return row !== undefined && this.defaultFor(row) === key
  }
  private inAList(row: string | undefined): boolean {
    return SHORTCUTS.find((one) => one.id === row)?.scope === 'panel'
  }
  set(id: string, key: string | null) {
    const held = this.written
    if (Object.keys(held).length >= MOST_OVERRIDES && !(id in held)) return
    this.overrides = { ...held, [id]: key }
    this.preset = 'custom'
    this.settle()
  }
  reset(id: string) {
    this.overrides = without(this.written, id)
    this.preset = 'custom'
    this.settle()
  }
  resetAll() {
    this.choose({ id: 'default', keys: {} })
  }
  private settle() {
    this.take(this.overrides, this.preset)
    this.share()
  }
  private take(overrides: KeyOverrides, preset: PresetId) {
    this.overrides = overrides
    this.preset = preset
    this.unkept = !keepJson(STORAGE_KEY, this.overrides)
    keep(PRESET_KEY, this.preset)
    for (const view of this.views) setShortcutKeys(view, this.overrides)
  }
  private readonly views = new Set<EditorView>()
  apply(view: EditorView) {
    this.views.add(view)
    setShortcutKeys(view, this.overrides)
  }
  forget(view: EditorView) {
    this.views.delete(view)
  }
  get forEditor(): KeyOverrides {
    return this.overrides
  }
  private readonly owed = new AccountOwed(OWED_KEY, undefined, (owed) =>
    this.take(usable(owed.shortcuts), knownPreset(owed.preset) ?? 'default'),
  )
  receive(remote: AccountSettings) {
    this.owed.follows()
    const theirs = remote.shortcuts
    if (this.owed.standing) {
      this.share()
      return
    }
    if (!theirs || typeof theirs !== 'object') {
      if (Object.keys(this.overrides).length || this.preset !== 'default') this.share()
      return
    }
    const usableOnes = usable(theirs)
    const named = knownPreset(remote.preset) ?? this.preset
    if (JSON.stringify(usableOnes) === JSON.stringify(this.overrides) && named === this.preset) {
      return
    }
    this.take(usableOnes, named)
  }
  private share() {
    this.owed.send({ shortcuts: this.overrides, preset: this.preset })
  }
  pressed(id: string, event: Keystroke): boolean {
    const key = this.keyFor(id)
    return !!key && matchesCombination(key, event, this.platform)
  }
  commandOn(event: Keystroke): Shortcut | undefined {
    const on = SHORTCUTS.filter(
      (one) => one.scope === 'app' && one.run && offeredHere(one) && this.pressed(one.id, event),
    )
    return on.find((one) => this.changed(one.id)) ?? on[0]
  }
  handle(event: KeyboardEvent, context: AppContext): boolean {
    if (event.defaultPrevented) return false
    const entry = this.commandOn(event)
    if (!entry?.run) return false
    event.preventDefault()
    ran(entry.id, 'shortcut')
    entry.run({ ...context, held: event.ctrlKey || event.metaKey || event.altKey, tapped: !event.repeat })
    return true
  }
  get saveHint(): string {
    return showCombination(WRITE_CHORD, this.platform)
  }
  writeKey(event: KeyboardEvent): boolean {
    if (event.defaultPrevented || !matchesCombination(WRITE_CHORD, event, this.platform)) {
      return false
    }
    event.preventDefault()
    saveFront()
    return true
  }
}
const ARIA_KEYS: Record<string, string> = { ' ': 'Space', '+': 'Plus' }
function ariaKeys(keys: NonNullable<ReturnType<typeof parseCombination>>): string {
  const held = (['ctrl', 'alt', 'shift', 'meta'] as const).filter((one) => keys[one])
  const names = { ctrl: 'Control', alt: 'Alt', shift: 'Shift', meta: 'Meta' }
  return [
    ...held.map((one) => names[one]),
    ARIA_KEYS[keys.key] ?? (keys.key.length === 1 ? keys.key.toUpperCase() : keys.key),
  ].join('+')
}
const goesWith = (one: Shortcut, other: Shortcut): boolean =>
  one.shares === other.id || (one.alias === true && one.id.startsWith(`${other.id}.`))
function placesOf(id: string): string[] {
  const prefix = id.split('.')[0] ?? id
  return [prefix, ...Object.keys(BORROWED_KEYS).filter((list) => BORROWED_KEYS[list]?.has(id))]
}
function usable(value: unknown): KeyOverrides {
  if (!isRecord(value)) return {}
  const kept: KeyOverrides = {}
  for (const [id, key] of Object.entries(value)) {
    if (key === null) kept[id] = null
    else if (typeof key === 'string' && key.length <= 40 && key.length > 0) kept[id] = key
    if (Object.keys(kept).length >= MOST_OVERRIDES) break
  }
  return kept
}
export const shortcuts = new Shortcuts()
const owned = new WeakSet<Element>()
const ICON = 'button[aria-label]:not(.orden-hint > *), [role="button"][aria-label]'
function iconTip(event: Event): void {
  if (event instanceof PointerEvent && event.pointerType !== 'mouse') return
  const node = event.target instanceof Element ? event.target.closest(ICON) : null
  if (!(node instanceof HTMLElement) || owned.has(node) || node.title || node.textContent.trim()) return
  shortcuts.tip(() => node.getAttribute('aria-label') ?? '')(node)
}
if (typeof document !== 'undefined') {
  document.addEventListener('pointerover', iconTip, { capture: true, passive: true })
  document.addEventListener('focusin', iconTip, { capture: true, passive: true })
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') watchLayout(window)
heardElsewhere([STORAGE_KEY, PRESET_KEY], () => shortcuts.restore())
