import { defaultKeyFor, type EditorView, type KeyOverrides, setShortcutKeys } from '@orden/editor'
import { untrack } from 'svelte'
import { AccountOwed, type AccountSettings } from '../../accounts/src/api'
import { type Modifier, tapOf } from '../../double-tap/src/api'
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
import { knownPreset, type PresetId, presetKeys } from './presets'
import { without, isRecord, Kept, KeptText, isNative } from '../../platform/src/api'
import {
  type AppContext,
  BORROWED_KEYS,
  BROWSER_KEYS,
  BY_ID,
  DICTATION_TAPS,
  FIXED_ENTRIES,
  offeredHere,
  runEntry,
  SHORTCUTS,
  type Shortcut,
  SYSTEM_KEYS,
} from './registry'
import { saveFront } from '../../save-place/src/api'

const WRITE_CHORD = 'Mod-s'
const MOST_OVERRIDES = 200
const NO_COMBINATION = 'That is not a key combination.'
const NAMED_KEY = /^[A-Z][A-Za-z0-9]*$/
const PRINTED_ELSEWHERE = /^[^\s!-~]{1,4}$/u
const TYPING_KEY = /^(Enter|Tab|Backspace|Delete|Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown)$/
const printed = (key: string) => key.length === 1 || PRINTED_ELSEWHERE.test(key)
class Shortcuts {
  private readonly kept = new Kept('orden:shortcuts', usable)
  private readonly chosen = new KeptText('orden:preset', knownPreset)
  readonly platform = currentPlatform()
  get preset(): PresetId {
    return this.chosen.value ?? (Object.keys(this.kept.value).length ? 'custom' : 'default')
  }
  readonly overrides: KeyOverrides = $derived(presetKeys(this.preset, this.platform) ?? this.kept.value)
  get forEditor(): KeyOverrides {
    return this.overrides
  }
  restore() {
    this.kept.reread()
    this.chosen.reread()
  }
  private readonly views = new Set<EditorView>()
  constructor() {
    $effect.root(() => {
      $effect(() => {
        const keys = this.overrides
        untrack(() => {
          for (const view of this.views) setShortcutKeys(view, keys)
        })
      })
    })
  }
  apply(view: EditorView) {
    this.views.add(view)
    setShortcutKeys(view, this.overrides)
  }
  forget(view: EditorView) {
    this.views.delete(view)
  }
  private change(preset: PresetId | null, make: (held: KeyOverrides) => KeyOverrides) {
    this.kept.change(presetKeys(preset, this.platform) ? () => ({}) : make)
    this.chosen.change(() => preset)
  }
  private choice(preset: PresetId, make: (held: KeyOverrides) => KeyOverrides) {
    this.change(preset, make)
    this.share()
  }
  choose(preset: Exclude<PresetId, 'custom'>) {
    this.choice(preset, () => ({}))
  }
  private own(make: (held: KeyOverrides) => KeyOverrides) {
    const set = presetKeys(this.chosen.now, this.platform)
    this.choice('custom', (held) => make(set ?? held))
  }
  set(id: string, key: string | null) {
    if (Object.keys(this.overrides).length >= MOST_OVERRIDES && !(id in this.overrides)) return
    this.own((held) => ({ ...held, [id]: key }))
  }
  reset(id: string) {
    this.own((held) => without(held, id))
  }
  private readonly owed = new AccountOwed(
    'orden:shortcuts-owed',
    ['shortcuts', 'preset'],
    (answer) => this.take(answer),
    (owed) => this.change(knownPreset(owed.preset), () => usable(owed.shortcuts)),
  )
  private share() {
    this.owed.send({ shortcuts: this.overrides, preset: this.preset })
  }
  receive(remote: AccountSettings) {
    if (!this.owed.receive(remote) || isRecord(remote.shortcuts)) return
    if (Object.keys(this.overrides).length || this.preset !== 'default') this.share()
  }
  private take(remote: AccountSettings) {
    if (!isRecord(remote.shortcuts)) return
    const theirs = usable(remote.shortcuts)
    const preset = knownPreset(remote.preset)
    if (JSON.stringify(theirs) !== JSON.stringify(this.overrides) || preset !== this.chosen.value)
      this.change(preset, () => theirs)
  }
  defaultFor(id: string): string | null {
    const entry = BY_ID.get(id)
    return entry ? defaultKeyFor(entry, this.platform) : null
  }
  keyFor(id: string): string | null {
    const chosen = this.overrides[id]
    return chosen === undefined ? this.defaultFor(id) : chosen
  }
  changed(id: string): boolean {
    return id in this.overrides && this.overrides[id] !== this.defaultFor(id)
  }
  shownAt(id: string): string {
    const other = BY_ID.get(id)?.shows
    const key = other && !this.overrides[id] && this.keyFor(other)
    return key && !this.conflicts(other, key).length ? other : id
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
      const keys = id ? ariaKeys(this.keyFor(this.shownAt(id)) ?? '', this.platform) : null
      if (keys) node.setAttribute('aria-keyshortcuts', keys)
      let off: (() => void) | undefined
      let gone = false
      const asleep = new AbortController()
      const wake = (event: Event) => {
        asleep.abort()
        void import('../../keytip/src/api').then((one) => {
          if (!gone) off = one.follow(node, said, () => (id ? this.hint(id) : undefined), event)
        })
      }
      for (const kind of ['pointerenter', 'focusin']) node.addEventListener(kind, wake, { signal: asleep.signal })
      return () => {
        gone = true
        owned.delete(node)
        asleep.abort()
        off?.()
      }
    }
  }
  tipped(at: Element, within: Element): Element | null {
    for (let one: Element | null = at; one && one !== within; one = one.parentElement) if (owned.has(one)) return one
    return null
  }
  private on(key: string, held: string | null): boolean {
    return !!held && sameCombination(held, key, this.platform)
  }
  conflicts(id: string, key: string): Shortcut[] {
    const row = BY_ID.get(id)
    const places = row?.contextual ? placesOf(id) : null
    return SHORTCUTS.filter((one) => {
      if (one.id === id || one.scope === 'fixed') return false
      if (row && (goesWith(one, row) || goesWith(row, one))) return false
      if (!one.contextual !== !places) return false
      if (places && !placesOf(one.id).some((place) => places.includes(place))) return false
      return this.on(key, this.keyFor(one.id))
    })
  }
  warning(key: string | null): string | null {
    if (!key) return null
    const taken = (list: string[]) => list.some((one) => this.on(key, one))
    if (taken(SYSTEM_KEYS[this.platform])) return 'Your system takes this key before the app sees it.'
    const said = key.trim().toLowerCase().split(/\s+/).join(' ')
    if (DICTATION_TAPS[this.platform].some((one) => one.toLowerCase() === said))
      return 'macOS can start dictation with this key too.'
    if (!isNative && taken(BROWSER_KEYS)) return 'Your browser takes this key before the app sees it.'
    return null
  }
  refuse(key: string, id = ''): string | null {
    const mac = this.platform === 'mac'
    const pressed = parseCombination(key, this.platform)
    if (!pressed || (pressed.meta && !mac)) return NO_COMBINATION
    const typed = printed(pressed.key)
    if (!typed && !NAMED_KEY.test(pressed.key) && !tapOf(key, this.platform)) return NO_COMBINATION
    if (BY_ID.get(id)?.scope === 'panel' || this.defaultFor(id) === key) return null
    if (!pressed.ctrl && !pressed.meta && !pressed.alt && (typed || TYPING_KEY.test(pressed.key)))
      return mac ? 'Hold ⌃, ⌥ or ⌘ as well.' : 'Hold Ctrl or Alt as well.'
    const fixed = FIXED_ENTRIES.find((one) => this.on(key, this.defaultFor(one.id)))
    return fixed ? `${showCombination(key, this.platform)} already runs ${fixed.label()}.` : null
  }
  pressed(id: string, event: Keystroke): boolean {
    const key = this.keyFor(id)
    return !!key && matchesCombination(key, event, this.platform)
  }
  commandOn(pressed: Keystroke | Modifier): Shortcut | undefined {
    const on = SHORTCUTS.filter((one) => {
      if (one.scope !== 'app' || !offeredHere(one)) return false
      return typeof pressed === 'string'
        ? tapOf(this.keyFor(one.id) ?? '', this.platform) === pressed
        : this.pressed(one.id, pressed)
    })
    return on.find((one) => this.changed(one.id)) ?? on[0]
  }
  handle(event: KeyboardEvent, context: AppContext): boolean {
    const entry = event.defaultPrevented ? undefined : this.commandOn(event)
    if (!entry) return false
    event.preventDefault()
    return runEntry(entry.id, { ...context, tapped: !event.repeat }, 'shortcut')
  }
  get saveHint(): string {
    return showCombination(WRITE_CHORD, this.platform)
  }
  writeKey(event: KeyboardEvent): boolean {
    if (event.defaultPrevented || !matchesCombination(WRITE_CHORD, event, this.platform)) return false
    event.preventDefault()
    saveFront()
    return true
  }
}
const ARIA_HELD = { ctrl: 'Control', alt: 'Alt', shift: 'Shift', meta: 'Meta' } as const
const ARIA_KEYS: Record<string, string> = { ' ': 'Space', '+': 'Plus' }
function ariaKeys(written: string, platform: Shortcuts['platform']): string | null {
  const keys = parseCombination(written, platform)
  if (!keys) return null
  const held = (['ctrl', 'alt', 'shift', 'meta'] as const).filter((one) => keys[one]).map((one) => ARIA_HELD[one])
  return [...held, ARIA_KEYS[keys.key] ?? (keys.key.length === 1 ? keys.key.toUpperCase() : keys.key)].join('+')
}
const goesWith = (one: Shortcut, other: Shortcut): boolean =>
  one.shares === other.id || (one.alias === true && one.id.startsWith(`${other.id}.`))
function placesOf(id: string): string[] {
  const prefix = id.split('.')[0] ?? id
  return [prefix, ...Object.keys(BORROWED_KEYS).filter((list) => BORROWED_KEYS[list]?.has(id))]
}
function usable(value: unknown): KeyOverrides {
  const all = Object.entries(isRecord(value) ? value : {})
  const fits = all.filter((one): one is [string, string | null] => {
    const key = one[1]
    return key === null || (typeof key === 'string' && key.length > 0 && key.length <= 40)
  })
  return Object.fromEntries(fits.slice(0, MOST_OVERRIDES))
}
export const shortcuts = new Shortcuts()
const owned = new WeakSet<Element>()
const ICON = 'button[aria-label]:not(.orden-hint > *, [data-captioned]), [role="button"][aria-label]'
const MARK = '[data-tip][aria-label]'
const wordless = (node: Element | null): node is HTMLElement => node instanceof HTMLElement && !node.textContent.trim()
function iconTip(event: Event): void {
  if (event instanceof PointerEvent && event.pointerType !== 'mouse') return
  const at = event.target instanceof Element ? event.target : null
  const node = [ICON, MARK].map((one) => at?.closest(one) ?? null).find(wordless)
  if (!node || owned.has(node) || node.title) return
  shortcuts.tip(() => node.getAttribute('aria-label') ?? '')(node)
}
if (typeof document !== 'undefined') {
  document.addEventListener('pointerover', iconTip, { capture: true, passive: true })
  document.addEventListener('focusin', iconTip, { capture: true, passive: true })
}
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') watchLayout(window)
