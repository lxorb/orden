import {
  isSchemeChoice,
  portOf,
  type Scheme,
  type SchemeChoice,
  type ThemeLooksPort,
  untilLoaded,
} from '@orden/contracts'
import type { Look } from '@orden/sync-core'
import { contrastCss } from '@orden/themes/contrast'
import { graphiteCss } from '@orden/themes/graphite'
import { everySurface } from '@orden/themes/write'
import { ACCENTS, accentSetting, DEFAULT_ACCENT } from './accents'
import { startup } from '../../launch/src/api'
import {
  log,
  without,
  forget,
  isBoolean,
  isNumber,
  isRecord,
  isString,
  keep,
  amend,
  quietly,
  Kept,
  recordOf,
  heardElsewhere,
  stored,
  storedText,
  invoke,
  isDesktop,
  tintSystemBars,
} from '../../platform/src/api'
import { chrome } from './chrome.svelte'
import { wearGeist } from './geist'
import { rememberGround } from './ground'
import {
  type ChosenSettings,
  declares,
  paintOf,
  paintsOver,
  SETTINGS_KEY,
  SHARED,
  type ThemeSetting,
  type ThemeValue,
  valueOf,
} from './settings'
import { customSheet, themeSheet } from './carried'
import { type Stamp, STAMP_LINE, stamped, stampOf } from './stamp'

interface ThemeInfo {
  id: string
  name: string
  variants: Scheme[]
  path?: string
  css?: string
  load?: () => Promise<string>
  pictured?: boolean
  page?: () => Promise<string>
  own?: () => Promise<() => ThemeSetting[]>
  stamp?: Stamp
}
export interface PageLook {
  scheme: Scheme
  css: string
}
interface ThemeFile {
  id: string
  name: string
  path: string
}
const STORAGE_KEY = 'orden:theme'
const SCHEME_KEY = 'orden:theme-scheme'
const STYLE_ID = 'orden-user-theme'
const CUSTOM_ID = 'orden-custom-css'
const ACCENT_KEY = 'orden:accent'
const SHEET_KEY = 'orden:theme-sheet'
const OFFERED_KEY = 'orden:contrast-offered'
const CONTRAST_THEME = 'contrast'
const GLASS_THEME = 'glass'
const DEFAULT_ID = 'default'
export function chosenFirst(css: string): string {
  const head = (place: string) => `var(--font-${place}-chosen,) `
  const stacks = css.replace(
    /(--font-(ui|content|mono)\s*:\s*)(?![\s]|var\(--font-)/g,
    (_whole, said: string, place: string) => said + head(place),
  )
  return stacks.replace(/([^{}]*)\{([^{}]*)\}/g, (whole, selector: string, body: string) => {
    if (!/font-family\s*:/.test(body)) return whole
    const place = /\b(code|pre|kbd|samp)\b/.test(selector) ? 'mono' : 'content'
    const fixed = body.replace(
      /(font-family\s*:\s*)(?![\s]|var\(--font-)/g,
      (_said, said: string) => said + head(place),
    )
    return `${selector}{${fixed}}`
  })
}
function looks(): Promise<ThemeLooksPort> {
  const found = portOf('theme.looks')
  return found.ok ? Promise.resolve(found.value) : Promise.reject(new Error(found.error.message))
}
export const FIRST_LOOK = { theme: 'graphite', accent: 'green' }
function firstLook(): Look {
  return { theme: FIRST_LOOK.theme, scheme: 'system', values: { [SHARED]: { accent: FIRST_LOOK.accent } } }
}
const GIVEN_KEY = 'orden:accent-given'
const GIVEN_BEFORE = 'yellow'
const MOVED_KEY = 'orden:theme-moved'
const DEFAULT_THEME: ThemeInfo = { id: DEFAULT_ID, name: 'Classic', variants: ['dark', 'light'] }
export const BUILT_INS: ThemeInfo[] = [
  DEFAULT_THEME,
  { id: CONTRAST_THEME, name: 'Contrast', variants: ['dark', 'light'], css: contrastCss },
  { id: FIRST_LOOK.theme, name: 'Graphite', variants: ['dark', 'light'], css: graphiteCss },
  {
    id: GLASS_THEME,
    name: 'Glass',
    variants: ['dark', 'light'],
    load: () => import('@orden/themes/glass').then((module) => module.glassCss),
    own: () => looks().then((port) => port.glassSettings()),
  },
  {
    id: 'wallpaper',
    name: 'Wallpaper',
    variants: ['dark', 'light'],
    pictured: true,
    page: () => import('@orden/themes/wallpaper').then((module) => module.wallpaperCss),
    load: () => looks().then((port) => port.wallpaperSheet()),
    own: () => looks().then((port) => port.wallpaperSettings()),
  },
]
export function isBuiltIn(id: string): boolean {
  return BUILT_INS.some((one) => one.id === id)
}
const LIGHT = '(prefers-color-scheme: light)'
const MORE = '(prefers-contrast: more)'
export function appSettings(): ThemeSetting[] {
  return [accentSetting()]
}
function isValue(one: unknown): one is ThemeValue {
  return isString(one) || isNumber(one) || isBoolean(one)
}
function drawersOf(saved: unknown): ChosenSettings {
  const own = appSettings().map((one) => one.id)
  return Object.fromEntries(
    Object.entries(recordOf(saved, isRecord)).map(([owner, values]) => {
      const held = Object.entries(recordOf(values, isValue))
      return [owner, Object.fromEntries(owner === SHARED ? held.filter(([id]) => own.includes(id)) : held)]
    }),
  )
}
function earlySheet(): { id: string; css: string } | null {
  const held = stored(SHEET_KEY)
  if (!isRecord(held) || typeof held.id !== 'string' || typeof held.css !== 'string') return null
  return { id: held.id, css: held.css }
}
const builtInOf = (stamp: Stamp | null | undefined) => (stamp && isBuiltIn(stamp.id) ? stamp.id : undefined)
function variantsOf(css: string): Scheme[] {
  const found = (['light', 'dark'] as const).filter((scheme) =>
    new RegExp(`\\[data-theme\\s*=\\s*['"]?${scheme}['"]?\\s*\\]`).test(css),
  )
  if (found.length) return [...found]
  return [/color-scheme\s*:\s*light/.test(css) ? 'light' : 'dark']
}
const FILE = 'file:'
function namedApart(themes: ThemeInfo[]): ThemeInfo[] {
  const taken: string[] = []
  return themes.map((theme) => {
    const plain = theme.name.trim().toLowerCase()
    const file = theme.path?.split(/[\\/]/).pop()
    const named = taken.includes(plain) && file ? { ...theme, name: `${theme.name} (${file})` } : theme
    taken.push(plain, named.name.trim().toLowerCase())
    return named
  })
}
interface Tried {
  id: string | null
  scheme: SchemeChoice | null
  values: Record<string, ThemeValue>
}
class Themes {
  private keptId = $state<string>(DEFAULT_ID)
  private keptScheme = $state<SchemeChoice>('system')
  private readonly drawers = new Kept(SETTINGS_KEY, drawersOf)
  private tried = $state.raw<Tried>({ id: null, scheme: null, values: {} })
  readonly id = $derived(this.tried.id ?? this.keptId)
  readonly scheme = $derived(this.tried.scheme ?? this.keptScheme)
  private readonly pickers = new Set<() => void>()
  private listed: Promise<void> = Promise.resolve()
  private sheet = $state('')
  private declared = $state.raw<ThemeSetting[]>([])
  private owned = $state.raw<{ id: string; list: () => ThemeSetting[] } | null>(null)
  private loaded = $state<Record<string, string>>({})
  private owns = true
  files = $state.raw<ThemeInfo[]>([])
  private preferred = $state<Scheme>('dark')
  offerContrast = $state(false)
  readonly accents = ACCENTS
  private readonly fromFolder = $derived(this.files.filter((file) => !builtInOf(file.stamp)))
  readonly all = $derived<ThemeInfo[]>(
    namedApart([...BUILT_INS.map((one) => this.withLoaded(one)), ...this.fromFolder]),
  )
  readonly active = $derived(this.all.find((one) => one.id === this.id) ?? DEFAULT_THEME)
  readonly wanted = $derived<Scheme>(this.scheme === 'system' ? this.preferred : this.scheme)
  readonly current = $derived<Scheme>(
    this.active.variants.includes(this.wanted) ? this.wanted : (this.active.variants[0] ?? this.wanted),
  )
  readonly installed = $derived(
    new Map(this.fromFolder.flatMap((file) => (file.stamp ? [[file.stamp.id, file] as const] : []))),
  )
  init(owns = true) {
    this.owns = owns
    const light = window.matchMedia(LIGHT)
    this.preferred = light.matches ? 'light' : 'dark'
    light.addEventListener('change', (event) => this.hear(event.matches ? 'light' : 'dark'))
    this.hearWindow()
    const first = this.readKept()
    if (owns) this.settleChoice(first)
    this.early = earlySheet()
    if ('FontFace' in globalThis) wearGeist()
    this.apply()
    this.listed = this.reload({ atLaunch: true }).catch(() => undefined)
    this.hearOthers()
  }
  private prefer(scheme: Scheme | null) {
    if (scheme === null || scheme === this.preferred) return
    this.preferred = scheme
    if (this.scheme === 'system') this.apply()
  }
  private hear(scheme: Scheme) {
    if (typeof this.toldApp !== 'string') this.prefer(scheme)
  }
  private hearWindow() {
    if (!isDesktop) return
    void import('@tauri-apps/api/window')
      .then(async ({ getCurrentWindow }) => {
        const shown = getCurrentWindow()
        await shown.onThemeChanged(({ payload }) => this.hear(payload))
        if (this.scheme === 'system') this.prefer(await shown.theme())
      })
      .catch((error: unknown) => {
        log('warn', `window appearance: ${error instanceof Error ? error.message : String(error)}`)
      })
  }
  private hearOthers() {
    heardElsewhere([STORAGE_KEY, SCHEME_KEY, SETTINGS_KEY], () => {
      this.readKept()
      this.apply()
      if (!this.lists(this.keptId)) this.listed = this.reload().catch(() => undefined)
    })
  }
  private lists(id: string): boolean {
    return this.all.some((one) => one.id === id)
  }
  private withLoaded(theme: ThemeInfo): ThemeInfo {
    const css = this.loaded[theme.id]
    return css === undefined ? theme : { ...theme, css }
  }
  warm() {
    for (const theme of this.all) {
      if (theme.css === undefined && theme.load) void this.fetched(theme).catch(() => undefined)
    }
  }
  async pageLook(asked: Scheme | 'app', on?: Scheme): Promise<PageLook> {
    const worn = asked === 'app'
    const scheme = on ?? (worn ? this.current : asked)
    const whole = worn && this.active.variants.includes(scheme)
    const css = (sheet: string | Promise<string>) => Promise.resolve(sheet).catch(quietly)
    const sheets = [
      await css(whole ? (this.active.page?.() ?? this.sheetOf(this.active)) : ''),
      await css(worn ? customSheet() : ''),
    ]
    const tokens = Object.entries(paintOf(whole ? this.settings : appSettings(), this.values, scheme))
    const painted = tokens.map(([token, value]) => `${token}: ${value};`).join(' ')
    return { scheme, css: [`:root:root:root { ${painted} }`, ...sheets].join('\n') }
  }
  private sheetOf(theme: ThemeInfo): string | Promise<string> {
    if (theme.css !== undefined) return theme.css
    if (theme.load) return this.fetched(theme)
    return theme.path ? themeSheet(theme.path) : ''
  }
  private async fetched(theme: ThemeInfo): Promise<string> {
    const held = this.loaded[theme.id]
    if (held !== undefined || !theme.load) return held ?? ''
    const css = await theme.load()
    this.loaded = { ...this.loaded, [theme.id]: css }
    return css
  }
  private readKept(): boolean {
    const saved = storedText(STORAGE_KEY)
    const chosen = storedText(SCHEME_KEY)
    const id = !saved || saved === 'null' || isSchemeChoice(saved) ? DEFAULT_ID : saved
    const first = id === DEFAULT_ID && !(saved && storedText(MOVED_KEY))
    this.keptScheme = isSchemeChoice(chosen) ? chosen : isSchemeChoice(saved) ? saved : 'system'
    this.keptId = first ? FIRST_LOOK.theme : id
    this.drawers.reread()
    return first
  }
  private settleChoice(first: boolean) {
    const unwritten = storedText(STORAGE_KEY) === null
    keep(SCHEME_KEY, this.keptScheme)
    keep(MOVED_KEY, 'yes')
    if (first) forget(STORAGE_KEY)
    else keep(STORAGE_KEY, this.keptId)
    this.offerTheContrastTheme()
    this.settleAccent(first, unwritten)
  }
  private settleAccent(first: boolean, unwritten: boolean) {
    const old = storedText(ACCENT_KEY)
    const held = this.drawers.value[SHARED]?.accent ?? old ?? undefined
    const given = storedText(GIVEN_KEY) ?? (unwritten && old === null ? GIVEN_BEFORE : '')
    const stillGiven = held === undefined ? first : held === given
    const accent = stillGiven ? FIRST_LOOK.accent : held
    if (accent !== undefined && accent !== this.drawers.value[SHARED]?.accent) this.keepValue(SHARED, 'accent', accent)
    keep(GIVEN_KEY, stillGiven ? FIRST_LOOK.accent : '')
  }
  private offerTheContrastTheme() {
    if (storedText(OFFERED_KEY) || !window.matchMedia(MORE).matches) return
    keep(OFFERED_KEY, 'yes')
    if (storedText(STORAGE_KEY) !== null && this.keptId !== DEFAULT_ID) return
    this.offerContrast = true
    this.keepId(CONTRAST_THEME)
  }
  async reload({ atLaunch = false } = {}) {
    let found: ThemeFile[]
    try {
      found = await invoke<ThemeFile[]>('list_themes')
    } catch (error) {
      log('warn', `themes: could not list the folder: ${String(error)}`)
      await this.loadCustom()
      return
    }
    const sheets = await Promise.all(found.map((file) => themeSheet(file.path).catch(() => '')))
    const held = this.files
    this.files = found.map((file, at): ThemeInfo => {
      const whole = sheets[at] ?? ''
      const before = whole ? undefined : held.find((one) => one.path === file.path)
      if (before) return before
      const stamp = stampOf(whole)
      const css = whole.replace(STAMP_LINE, '')
      return {
        ...file,
        ...(stamp ? { name: stamp.name, stamp } : {}),
        variants: variantsOf(css),
        ...(whole ? { css } : {}),
      }
    })
    const worn = this.wornAs(this.keptId)
    if (worn !== this.keptId) this.keepId(worn)
    else if (this.lists(worn)) this.apply()
    else {
      this.keepId(DEFAULT_ID)
      if (!atLaunch) this.tellPicked()
    }
    await this.loadCustom()
  }
  private async loadCustom() {
    const css = await customSheet().catch(() => '')
    styleTag(CUSTOM_ID, css.trim() && everySurface(css))
  }
  select(id: string) {
    this.tried = { ...this.tried, id: null }
    this.keepId(id)
    this.tellPicked()
  }
  private keepId(id: string) {
    this.keptId = id
    if (this.owns) keep(STORAGE_KEY, id)
    this.apply()
  }
  readonly kept = $derived({
    id: this.keptId,
    scheme: this.keptScheme,
    accent: String(valueOf(accentSetting(), this.drawers.value[SHARED]?.accent)),
  })
  picked(run: () => void): () => void {
    this.pickers.add(run)
    return () => this.pickers.delete(run)
  }
  private tellPicked() {
    for (const run of this.pickers) run()
  }
  look(): Look {
    const file = this.files.find((one) => one.id === this.keptId)
    const css = file?.css === undefined ? '' : file.stamp ? stamped(file.stamp, file.css) : file.css
    return { theme: this.keptId, scheme: this.keptScheme, values: this.drawers.value, css }
  }
  async wearLook(look: Look) {
    const id = await this.reachable(look)
    const values = drawersOf(look.values)
    const held = this.look()
    if (id === held.theme && look.scheme === held.scheme && JSON.stringify(values) === JSON.stringify(held.values))
      return
    this.drawers.change(() => values)
    keep(GIVEN_KEY, '')
    this.keptScheme = look.scheme
    keep(SCHEME_KEY, look.scheme)
    keep(MOVED_KEY, 'yes')
    this.keepId(id)
  }
  given(): boolean {
    return (
      storedText(STORAGE_KEY) === null &&
      storedText(GIVEN_KEY) === FIRST_LOOK.accent &&
      JSON.stringify({ ...this.look(), css: undefined }) === JSON.stringify(firstLook())
    )
  }
  async wearFirst() {
    await this.wearLook(firstLook())
    forget(STORAGE_KEY)
    keep(GIVEN_KEY, FIRST_LOOK.accent)
  }
  private wornAs(id: string, css = ''): string {
    const file = this.files.find((one) => one.id === id)
    return builtInOf(file ? file.stamp : id.startsWith(FILE) ? stampOf(css) : null) ?? id
  }
  private async reachable(look: Look): Promise<string> {
    const worn = () => this.wornAs(look.theme, look.css)
    const here = () => this.lists(worn())
    if (!here()) await this.listed
    if (here()) return worn()
    const stem = look.theme.startsWith(FILE) ? look.theme.slice(FILE.length) : ''
    if (!look.css || !stem) return this.keptId
    try {
      await invoke<string>('write_theme', { id: stem, css: look.css })
      await this.reload()
    } catch (error) {
      log('warn', `themes: could not keep ${stem} from the account: ${String(error)}`)
    }
    return here() ? worn() : this.keptId
  }
  preview(id: string, scheme: SchemeChoice, accent: string) {
    const { kept } = this
    const tried: Tried = {
      id: id === kept.id ? null : id,
      scheme: scheme === kept.scheme ? null : scheme,
      values: accent === kept.accent ? {} : { accent },
    }
    if (JSON.stringify(tried) === JSON.stringify(this.tried)) return
    this.tried = tried
    this.apply()
  }
  readonly switchable = $derived(this.active.variants.length > 1)
  offers(choice: SchemeChoice): boolean {
    return this.switchable || choice === this.current
  }
  readonly shown = $derived<SchemeChoice>(this.switchable ? this.scheme : this.current)
  setScheme(choice: SchemeChoice) {
    if (!this.offers(choice)) return
    this.tried = { ...this.tried, scheme: null }
    this.keptScheme = choice
    keep(SCHEME_KEY, choice)
    this.apply()
    this.tellPicked()
  }
  toggle() {
    if (!this.switchable) return
    this.setScheme(this.current === 'dark' ? 'light' : 'dark')
  }
  readonly settings = $derived<ThemeSetting[]>([
    ...appSettings().filter((one) => !paintsOver(this.sheet, one)),
    ...(this.owned?.id === this.id ? this.owned.list() : []),
    ...this.declared,
  ])
  private drawerOf(setting: ThemeSetting): string {
    return setting.shared === true ? SHARED : this.id
  }
  readonly values = $derived<Record<string, ThemeValue>>(
    Object.fromEntries(
      this.settings.map((one) => [one.id, valueOf(one, this.tried.values[one.id] ?? this.keptOf(one))]),
    ),
  )
  private keptOf(setting: ThemeSetting): ThemeValue | undefined {
    return this.keptFor(this.drawerOf(setting), setting.id)
  }
  keptFor(owner: string, id: string): ThemeValue | undefined {
    return this.drawers.value[owner]?.[id]
  }
  setFor(drawer: string, id: string, value: ThemeValue) {
    this.keepValue(drawer, id, value)
    if (drawer === SHARED && id === 'accent') keep(GIVEN_KEY, '')
    const setting = this.settings.find((one) => one.id === id && this.drawerOf(one) === drawer)
    if (setting) {
      this.tried = { ...this.tried, values: without(this.tried.values, id) }
      this.paintSettings()
    }
    this.tellPicked()
  }
  private keepValue(drawer: string, id: string, value: ThemeValue) {
    this.drawers.change((held) => ({ ...held, [drawer]: { ...held[drawer], [id]: value } }))
  }
  set(id: string, value: ThemeValue) {
    const setting = this.settings.find((one) => one.id === id)
    if (setting) this.setFor(this.drawerOf(setting), id, value)
  }
  get previewing(): boolean {
    if (this.id !== this.keptId || this.scheme !== this.keptScheme) return true
    return this.settings.some((one) => this.values[one.id] !== valueOf(one, this.keptOf(one)))
  }
  try(id: string, value: ThemeValue) {
    if (this.tried.values[id] === value) return
    this.tried = { ...this.tried, values: { ...this.tried.values, [id]: value } }
    this.paintSettings()
  }
  readonly accent = $derived<string>(String(this.values.accent ?? DEFAULT_ACCENT))
  readonly accentIsTheme = $derived(!this.settings.some((one) => one.id === 'accent'))
  setAccent(id: string) {
    this.set('accent', id)
  }
  private painted: string[] = []
  private paintSettings() {
    const style = document.documentElement.style
    for (const token of this.painted) style.removeProperty(token)
    const tokens = paintOf(this.settings, this.values, this.current)
    for (const [token, value] of Object.entries(tokens)) style.setProperty(token, value)
    this.painted = Object.keys(tokens)
  }
  private applied = 0
  private wearing = ''
  rewear(id: string, kept = true) {
    this.loaded = without(this.loaded, id)
    if (this.id === id) this.apply(kept)
  }
  private early: { id: string; css: string } | null = null
  private keeps(asked: boolean): boolean {
    return asked && this.owns && !this.previewing
  }
  private apply(kept = true) {
    const theme = this.active
    const applying = ++this.applied
    document.documentElement.dataset.theme = this.current
    const early = this.early?.id === theme.id ? this.early.css : undefined
    this.early = null
    const sheet = this.sheetOf(theme)
    if (typeof sheet === 'string') this.wear(sheet, kept)
    else {
      if (early !== undefined) this.wear(early, false)
      void sheet
        .catch(() => '')
        .then((css) => {
          if (applying === this.applied) this.wear(css, kept)
        })
    }
    if (this.owns) {
      if (theme.pictured === true) this.wakeWallpaper()
      this.followWhatIsOpen(theme.id === GLASS_THEME, this.keeps(kept))
    }
    this.paintSystemBars()
    if (this.keeps(kept)) rememberGround()
  }
  private woken = false
  private wakeWallpaper() {
    if (this.woken) return
    this.woken = true
    void startup
      .turn('doors')
      .then(() => looks())
      .then((port) => (this.active.pictured === true ? port.wakeWallpaper() : undefined))
      .catch(() => undefined)
  }
  private followWhatIsOpen(glass: boolean, kept: boolean) {
    if (!glass) {
      chrome.sleep()
      if (kept) chrome.forget()
      return
    }
    chrome.wake(this.current)
    void looks()
      .then((port) => port.follow())
      .catch(() => undefined)
  }
  private wear(css: string, kept: boolean) {
    this.inject(css)
    if (isDesktop && this.owns) void invoke('wear_page_styles', { css }).catch(() => undefined)
    const sheet = css.replace(STAMP_LINE, '')
    if (sheet !== this.sheet && (this.wearing !== this.id || !declares(sheet))) this.declared = []
    this.wearing = this.id
    this.sheet = sheet
    this.paintSettings()
    this.paintSystemBars()
    if (this.keeps(kept)) this.keepSheet(css)
    if (declares(sheet)) void this.readDeclarations(sheet)
    if (this.active.own && this.owned?.id !== this.id) void this.readOwn(this.active)
  }
  private async readOwn(theme: ThemeInfo) {
    if (!theme.own) return
    const list = await theme.own().catch(() => null)
    if (!list || this.id !== theme.id) return
    this.owned = { id: theme.id, list }
    this.paintSettings()
  }
  private keepSheet(css: string) {
    const theme = this.active
    if (theme.load === undefined && theme.path === undefined) {
      forget(SHEET_KEY)
      return
    }
    if (earlySheet()?.css !== css) amend(SHEET_KEY, () => ({ id: theme.id, css }))
  }
  private async readDeclarations(css: string) {
    const applying = this.applied
    const { declaredIn, readProperty } = await untilLoaded(() => import('./declared'))
    if (applying !== this.applied || css !== this.sheet) return
    this.declared = declaredIn(css, readProperty)
    this.paintSettings()
  }
  private paintSystemBars() {
    const tag = document.querySelector('meta[name="theme-color"]')
    if (tag) {
      const background = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()
      if (background) tag.setAttribute('content', background)
    }
    tintSystemBars(this.current === 'dark')
    this.tellApp()
  }
  private toldApp: Scheme | null | undefined = undefined
  private telling = Promise.resolve()
  private tellApp() {
    if (!isDesktop || !this.owns) return
    const told = this.scheme === 'system' && this.switchable ? null : this.current
    if (told === this.toldApp) return
    this.toldApp = told
    this.telling = this.telling
      .then(async () => {
        if (told !== this.toldApp) return
        const { setTheme } = await import('@tauri-apps/api/app')
        await setTheme(told)
        if (told !== null) return
        const { getCurrentWindow } = await import('@tauri-apps/api/window')
        const worn = await getCurrentWindow().theme()
        if (this.toldApp === null) this.prefer(worn)
      })
      .catch((error: unknown) => {
        log('warn', `app appearance: ${error instanceof Error ? error.message : String(error)}`)
      })
  }
  private inject(css: string) {
    styleTag(STYLE_ID, css && everySurface(chosenFirst(css)), document.getElementById(CUSTOM_ID))
  }
}
function styleTag(id: string, css: string, before: Element | null = null) {
  let style = document.getElementById(id)
  if (!css) {
    style?.remove()
    return
  }
  if (!style) {
    style = document.createElement('style')
    style.id = id
    document.head.insertBefore(style, before)
  }
  style.textContent = css
}
export const theme = new Themes()
