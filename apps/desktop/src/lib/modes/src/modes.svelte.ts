import {
  modeEffects,
  type ModeSettings,
  setCloseBrackets,
  setCodeLineNumbers,
  setHeadingNumbers,
  setLineHeight,
  setMeasure,
  setQuietMarks,
  setRightToLeft,
  setEquationNumbers,
  setSmartPunctuation,
  remeasure,
  setSourceMode,
  setSpellcheck,
  setHighlightColour,
  setVim,
  onVimMode,
  type VimMode,
  type EditorView,
} from '@orden/editor'
import { unawaited } from '@orden/contracts'
import { highlightTone, type HighlightColour } from '@orden/markdown/highlights'
import { SvelteMap } from 'svelte/reactivity'
import { AccountOwed, api, type AccountSettings } from '../../accounts/src/api'
import { isPaper, type Paper } from '@orden/markdown/papers'
import { type ConflictRule, conflictRule, DEFAULT_RULE } from '../../sync-mirror/src/api'
import {
  isBoolean,
  isNumber,
  isRecord,
  isString,
  heardElsewhere,
  keepJson,
  stored,
  stringList,
  currentWindow,
  invoke,
  isDesktop,
  platform,
} from '../../platform/src/api'
import { opening } from '../../documents/src/api'

const STORAGE_KEY = 'orden:modes'
const OWED_KEY = 'orden:modes-owed'
const ZOOM_STEPS = [0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6, 1.8, 2]
export const INTERFACE_ZOOMS = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2]
export const KEEP_MONTH = 30
export const KEEP_YEAR = 365
const KEEP_VERSIONS: readonly number[] = [KEEP_MONTH, KEEP_YEAR]
export const REMIND_BEFORE: readonly number[] = [0, 5, 15, 30, 60, -1]
export const WIDTHS = [32, 38, 42, 48, 50, 60, 80] as const
const FORMER_WIDTH = 42
export const LINE_HEIGHTS = [1.5, 1.62, 1.72, 1.85, 2] as const
const STEPS: Record<'zoom' | 'width' | 'lineHeight', readonly number[]> = {
  zoom: ZOOM_STEPS,
  width: WIDTHS,
  lineHeight: LINE_HEIGHTS,
}
const FRAMES = ['orden', 'system'] as const
type Frame = (typeof FRAMES)[number]
export const choosesFrame = (): boolean => isDesktop && platform() === 'linux'
export const VIM_WORDS: Record<VimMode, string> = {
  normal: 'NORMAL',
  insert: 'INSERT',
  visual: 'VISUAL',
  replace: 'REPLACE',
}
export type FontPlace = 'ui' | 'content' | 'mono'
type Fonts = Record<FontPlace, string>
export function familyName(value: unknown): string {
  if (!isString(value)) return ''
  const name = value.trim().replace(/\s+/g, ' ')
  return /^[\p{L}\p{N}][\p{L}\p{N} ._&+-]{0,63}$/u.test(name) ? name : ''
}
export type OpenCodeConfig = Readonly<Record<string, unknown>>
const OPENCODE_BYTES = 8 * 1024
const SECRET_KEYS = new Set(['apiKey', 'headers', 'key', 'token', 'password'])
function holdsSecret(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(holdsSecret)
  if (!isRecord(value)) return false
  return Object.entries(value).some(([name, one]) => SECRET_KEYS.has(name) || holdsSecret(one))
}
function openCodeOf(value: unknown): OpenCodeConfig | undefined {
  if (!isRecord(value) || holdsSecret(value)) return undefined
  const text = JSON.stringify(value)
  return new TextEncoder().encode(text).length <= OPENCODE_BYTES ? (JSON.parse(text) as OpenCodeConfig) : undefined
}
const sizeIn = (parts: number) => (value: unknown) =>
  isNumber(value) && value !== 0 ? Math.round(value * parts) / parts : undefined
const oneOf = (choices: readonly number[]) => (value: unknown) =>
  isNumber(value) && choices.includes(value) ? value : undefined

interface Setting<T> {
  start: T
  read(value: unknown): T | undefined
  account?: true
  root?(value: T, was: T): void
  editor?(view: EditorView, value: T): void
}
const setting = <T>(row: Setting<T>): Setting<T> => row
const toggle = (start: boolean, row: Omit<Setting<boolean>, 'start' | 'read'> = {}): Setting<boolean> => ({
  start,
  read: (value) => (isBoolean(value) ? value : undefined),
  ...row,
})
const SETTINGS = {
  source: toggle(false, {
    root: (on) => {
      opening.source = on
    },
  }),
  quietMarks: toggle(false, { account: true, editor: setQuietMarks }),
  punctuation: toggle(false, { editor: setSmartPunctuation }),
  numbers: toggle(false, { editor: setHeadingNumbers }),
  lineNumbers: toggle(false, { editor: setCodeLineNumbers }),
  rtl: toggle(false, { editor: setRightToLeft }),
  equationNumbers: toggle(false, { editor: setEquationNumbers }),
  zoom: setting<number>({
    start: 1,
    read: sizeIn(100),
    root: (zoom) => {
      document.documentElement.style.setProperty('--zoom', String(zoom))
    },
    editor: remeasure,
  }),
  width: setting<number>({ start: 48, read: sizeIn(1), editor: setMeasure }),
  lineHeight: setting<number>({ start: 1.72, read: sizeIn(100), editor: setLineHeight }),
  spellcheck: toggle(true, {
    editor: (view, on) => {
      setSpellcheck(view, on, modes.dictionary)
    },
  }),
  spellLanguages: setting<string[]>({
    start: [],
    read: (value) => stringList(value) ?? undefined,
    root: (chosen) => {
      if (isDesktop) void import('../../spelling/src/api').then((one) => one.tellEngine(one.inForceNow(chosen)))
    },
    editor: (view) => {
      setSpellcheck(view, modes.spellcheck, modes.dictionary)
    },
  }),
  alwaysOnTop: toggle(false, {
    root: (on, was) => {
      if (on === was) return
      void currentWindow()
        .then((window) => window.setAlwaysOnTop(on))
        .catch(() => undefined)
    },
  }),
  closeBrackets: toggle(true, { editor: setCloseBrackets }),
  vim: toggle(false, { account: true, editor: setVim }),
  pagesPaper: setting<Paper>({ start: 'a4', read: (value) => (isPaper(value) ? value : undefined) }),
  frame: setting<Frame>({
    start: 'orden',
    read: (value) => (choosesFrame() ? FRAMES.find((one) => one === value) : undefined),
    root: (frame) => {
      modes.askFrame(frame)
    },
  }),
  hand: toggle(false, {
    root: (on) => {
      if (on) document.documentElement.dataset.pointer = 'hand'
      else delete document.documentElement.dataset.pointer
    },
  }),
  headingColours: toggle(false, {
    root: (on) => {
      document.documentElement.toggleAttribute('data-heading-colours', on)
    },
  }),
  fonts: setting<Fonts>({
    start: { ui: '', content: '', mono: '' },
    read: (value) =>
      isRecord(value)
        ? { ui: familyName(value.ui), content: familyName(value.content), mono: familyName(value.mono) }
        : undefined,
    root: (fonts) => {
      for (const [place, family] of Object.entries(fonts)) {
        document.documentElement.style.setProperty(`--font-${place}-chosen`, family ? `"${family}",` : '')
      }
    },
    editor: (view) => {
      view.requestMeasure()
    },
  }),
  conflicts: setting<ConflictRule>({
    start: DEFAULT_RULE,
    read: (value) => conflictRule(value) ?? undefined,
    account: true,
  }),
  keepVersions: setting<number>({ start: KEEP_MONTH, read: oneOf(KEEP_VERSIONS), account: true }),
  remindBefore: setting<number>({ start: 0, read: oneOf(REMIND_BEFORE), account: true }),
  opencode: setting<OpenCodeConfig>({ start: {}, read: openCodeOf, account: true }),
  highlightTone: setting<number | null>({
    start: null,
    read: (value) => (isNumber(value) || value === null ? highlightTone(value).tone : undefined),
    account: true,
    root: (tone) => {
      setHighlightColour(highlightTone(tone))
    },
  }),
  confirmMove: toggle(true, { account: true }),
  confirmCopy: toggle(true, { account: true }),
  confirmDelete: toggle(true, { account: true }),
  confirmArchive: toggle(true, { account: true }),
  confirmRestore: toggle(true, { account: true }),
  tourSeen: toggle(false, { account: true }),
}
type Name = keyof typeof SETTINGS
type Settings = { readonly [K in Name]: (typeof SETTINGS)[K]['start'] }
type Toggle = { [K in Name]: Settings[K] extends boolean ? K : never }[Name]
type Said<T> = T extends string ? string : T
export type Confirming = Extract<Name, `confirm${string}`>
const ROWS: Record<Name, Setting<unknown>> = SETTINGS
const NAMES = Object.keys(SETTINGS) as Name[]
const CARRIED = NAMES.filter((name) => ROWS[name].account)
export const DEFAULTS = Object.fromEntries(NAMES.map((name) => [name, ROWS[name].start])) as Settings
const same = (one: unknown, other: unknown): boolean => JSON.stringify(one) === JSON.stringify(other)
const fromOlder = (saved: Record<string, unknown>): Record<string, unknown> => ({
  spellLanguages: isString(saved.spellLanguage) && saved.spellLanguage !== 'system' ? [saved.spellLanguage] : [],
  ...saved,
  ...(saved.width === FORMER_WIDTH ? { width: DEFAULTS.width } : {}),
})

interface Shown {
  tab: { source: boolean }
  kept: () => void
}
const values = new SvelteMap<string, unknown>(Object.entries(DEFAULTS))
class Modes extends (Object as unknown as new () => Settings) {
  interfaceZoom = $state(1)
  worn = $state<Frame>(DEFAULTS.frame)
  readonly vimModes = new SvelteMap<EditorView, VimMode>()
  private restarts = Promise.resolve(false)
  private readonly views = new Set<EditorView>()
  private readonly shown = new WeakMap<EditorView, Shown>()
  private readonly owed = new AccountOwed(OWED_KEY, undefined, (owed) => this.backToDefaults(owed))
  constructor() {
    super()
    for (const name of NAMES) Object.defineProperty(this, name, { get: () => values.get(name) })
    onVimMode((view, mode) => {
      if (mode) this.vimModes.set(view, mode)
      else this.vimModes.delete(view)
    })
    heardElsewhere([STORAGE_KEY], () => this.restore())
  }
  restore() {
    const saved = stored(STORAGE_KEY)
    const kept = isRecord(saved) ? fromOlder(saved) : Object.fromEntries(values)
    for (const name of NAMES) {
      const row = ROWS[name]
      if (!this.hold(name, row.read(kept[name]) ?? row.start)) row.root?.(this[name], this[name])
    }
  }
  set<K extends Name>(name: K, value: Said<Settings[K]>, view?: EditorView) {
    if (this.change(name, value, view) && ROWS[name].account) this.owed.send({ [name]: this[name] })
  }
  toggle(name: Toggle, view?: EditorView) {
    this.set(name, !this[name], view)
  }
  step(name: keyof typeof STEPS, direction: number, view?: EditorView) {
    const now = this[name]
    const steps = direction > 0 ? STEPS[name] : [...STEPS[name]].reverse()
    this.set(name, steps.find((one) => (direction > 0 ? one > now : one < now)) ?? now, view)
  }
  setZoom(value: number) {
    const nearest = ZOOM_STEPS.reduce((best, one) => (Math.abs(one - value) < Math.abs(best - value) ? one : best))
    if (nearest === this.zoom && value !== nearest) this.step('zoom', value > nearest ? 1 : -1)
    else this.set('zoom', nearest)
  }
  setFont(place: FontPlace, family: string) {
    this.set('fonts', { ...this.fonts, [place]: family })
  }
  setFrame(value: string): Promise<boolean> {
    const was = this.frame
    this.set('frame', value)
    return this.frame === was ? Promise.resolve(false) : this.restarts
  }
  private change(name: Name, said: unknown, view?: EditorView): boolean {
    const value = ROWS[name].read(said)
    if (value === undefined || !this.hold(name, value, view)) return false
    const now = stored(STORAGE_KEY)
    keepJson(STORAGE_KEY, { ...Object.fromEntries(values), ...(isRecord(now) ? now : {}), [name]: value })
    return true
  }
  private hold(name: Name, value: unknown, view?: EditorView): boolean {
    const was = this[name]
    if (same(value, was)) return false
    values.set(name, value)
    const row = ROWS[name]
    row.root?.(value, was)
    for (const one of new Set(view ? [view, ...this.views] : this.views)) row.editor?.(one, value)
    return true
  }
  askFrame(wanted: Frame) {
    if (!choosesFrame()) {
      this.wear(wanted)
      return
    }
    this.restarts = invoke<boolean>('set_frame', { system: wanted === 'system' }).then(
      (system) => {
        if (this.frame === wanted) this.wear(system ? 'system' : 'orden')
        return this.worn !== this.frame
      },
      () => false,
    )
  }
  private wear(frame: Frame) {
    this.worn = frame
    document.documentElement.dataset.frame = frame
  }
  async askInterfaceZoom() {
    this.interfaceZoom = await invoke<number>('interface_zoom_chosen')
  }
  async setInterfaceZoom(factor: number) {
    await invoke('interface_zoom_choose', { factor })
      .then(() => {
        this.interfaceZoom = factor
      })
      .catch(() => undefined)
  }
  shows(view: EditorView, tab: Shown['tab'], kept: () => void) {
    this.shown.set(view, { tab, kept })
  }
  sourceIn(view: EditorView | undefined): boolean {
    const tab = view ? this.shown.get(view)?.tab : undefined
    return !!tab?.source
  }
  get settings(): ModeSettings {
    return {
      source: this.source,
      readOnly: false,
      quietMarks: this.quietMarks,
      punctuation: this.punctuation,
      numbers: this.numbers,
      lineNumbers: this.lineNumbers,
      rtl: this.rtl,
      equationNumbers: this.equationNumbers,
      spellcheck: this.spellcheck,
      dictionary: this.dictionary,
      closeBrackets: this.closeBrackets,
      vim: this.vim,
    }
  }
  settingsFor(tab: Shown['tab']): ModeSettings {
    return { ...this.settings, source: tab.source }
  }
  apply(view: EditorView) {
    this.views.add(view)
    const tab = this.shown.get(view)?.tab
    view.dispatch({ effects: modeEffects(tab ? this.settingsFor(tab) : this.settings) })
    setMeasure(view, this.width)
    setLineHeight(view, this.lineHeight)
  }
  forget(view: EditorView) {
    this.views.delete(view)
    this.vimModes.delete(view)
  }
  sourceable(view: EditorView | undefined): boolean {
    return !!view && this.shown.has(view)
  }
  toggleSource(view?: EditorView) {
    const shown = view ? this.shown.get(view) : undefined
    if (!view || !shown) return
    const on = !this.sourceIn(view)
    shown.tab.source = on
    shown.kept()
    setSourceMode(view, on)
  }
  get dictionary(): string | undefined {
    return this.spellLanguages.length === 1 ? this.spellLanguages[0] : undefined
  }
  get highlight(): HighlightColour {
    return highlightTone(this.highlightTone)
  }
  vimModeOf(view: EditorView | undefined): VimMode | null {
    return (view && this.vimModes.get(view)) ?? null
  }
  async adopt(token: string): Promise<AccountSettings | null> {
    const asked = this.owed.sends
    const session = this.owed.session
    await this.owed.settle(token)
    if (this.owed.session !== session) return null
    let remote: AccountSettings
    try {
      const answer = await api.settings(token)
      if (this.owed.session !== session) return null
      remote = answer.settings
      if (answer.key?.set) unawaited(api.removeAskKey(token).catch(() => undefined))
    } catch {
      return null
    }
    if (this.owed.sends === asked && !this.owed.standing) {
      const said = remote as Record<string, unknown>
      for (const name of CARRIED) this.change(name, said[name])
    }
    return remote
  }
  private backToDefaults(owed: AccountSettings) {
    const said = owed as Record<string, unknown>
    for (const name of CARRIED) this.change(name, ROWS[name].read(said[name]) ?? ROWS[name].start)
  }
}
export const modes = new Modes()
