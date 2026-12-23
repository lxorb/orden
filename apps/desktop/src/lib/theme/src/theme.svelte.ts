import { isSchemeChoice, portOf, type Scheme, type SchemeChoice, type ThemeLooksPort } from '@orden/contracts'
import type { Look } from '@orden/sync-core'
import { contrastCss } from '@orden/themes/contrast'
import { graphiteCss } from '@orden/themes/graphite'
import { everySurface } from '@orden/themes/write'
import { ACCENTS, accentSetting, DEFAULT_ACCENT } from './accents'
import { tintSystemBars } from '../../platform/src/api'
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
  keepJson,
  recordOf,
  heardElsewhere,
  stored,
  storedText,
  invoke,
  isDesktop,
  platform,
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
  seeThrough?: boolean
  own?: () => Promise<() => ThemeSetting[]>
  stamp?: Stamp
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
const DEFAULT_ID = 'default'
const DEFAULT_THEME: ThemeInfo = {
  id: DEFAULT_ID,
  name: 'Classic',
  variants: ['dark', 'light'],
}
const CONTRAST: ThemeInfo = {
  id: CONTRAST_THEME,
  name: 'Contrast',
  variants: ['dark', 'light'],
  css: contrastCss,
}
const GRAPHITE: ThemeInfo = {
  id: 'graphite',
  name: 'Graphite',
  variants: ['dark', 'light'],
  css: graphiteCss,
}
const GLASS_THEME = 'glass'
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
const GLASS: ThemeInfo = {
  id: GLASS_THEME,
  name: 'Glass',
  variants: ['dark', 'light'],
  seeThrough: true,
  load: () => import('@orden/themes/glass').then((module) => module.glassCss),
  own: () => looks().then((port) => port.glassSettings()),
}
export const FIRST_LOOK = { theme: GRAPHITE.id, accent: 'green' }
function firstLook(): Look {
  return { theme: FIRST_LOOK.theme, scheme: 'system', values: { [SHARED]: { accent: FIRST_LOOK.accent } } }
}
const GIVEN_KEY = 'orden:accent-given'
const GIVEN_BEFORE = 'yellow'
const MOVED_KEY = 'orden:theme-moved'
const WALLPAPER: ThemeInfo = {
  id: 'wallpaper',
  name: 'Wallpaper',
  variants: ['dark', 'light'],
  pictured: true,
  seeThrough: true,
  load: () => looks().then((port) => port.wallpaperSheet()),
  own: () => looks().then((port) => port.wallpaperSettings()),
}
export function isBuiltIn(id: string): boolean {
  return builtIns().some((one) => one.id === id)
}
export function builtIns(): ThemeInfo[] {
  return [DEFAULT_THEME, CONTRAST, GRAPHITE, GLASS, WALLPAPER]
}
const LIGHT = '(prefers-color-scheme: light)'
const MORE = '(prefers-contrast: more)'
export function appSettings(): ThemeSetting[] {
  return [accentSetting()]
}
function isValue(one: unknown): one is ThemeValue {
  return isString(one) || isNumber(one) || isBoolean(one)
}
function storedSettings(): ChosenSettings {
  return Object.fromEntries(
    Object.entries(recordOf(stored(SETTINGS_KEY), isRecord)).map(([owner, values]) => [
      owner,
      recordOf(values, isValue),
    ]),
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
class Themes {
  id = $state<string>(DEFAULT_ID)
  scheme = $state<SchemeChoice>('system')
  private keptId = $state<string>(DEFAULT_ID)
  private keptScheme = $state<SchemeChoice>('system')
  private readonly pickers = new Set<() => void>()
  private readonly wearers = new Set<() => void>()
  private listed: Promise<void> = Promise.resolve()
  private chosen = $state.raw<ChosenSettings>({})
  private trying = $state<Record<string, ThemeValue>>({})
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
    namedApart([
      DEFAULT_THEME,
      CONTRAST,
      GRAPHITE,
      this.withLoaded(GLASS),
      this.withLoaded(WALLPAPER),
      ...this.fromFolder,
    ]),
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
    light.addEventListener('change', (event) => this.prefer(event.matches ? 'light' : 'dark'))
    this.hearWindow()
    if (owns) {
      const unwritten = storedText(STORAGE_KEY) === null
      const first = this.restoreChoice()
      this.offerTheContrastTheme()
      this.restoreSettings(first, unwritten)
    } else this.readChosen()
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
  private windowHeardOn: Window | null = null
  private hearWindow() {
    if (this.windowHeardOn === window || !isDesktop) return
    this.windowHeardOn = window
    void import('@tauri-apps/api/window')
      .then(async ({ getCurrentWindow }) => {
        const shown = getCurrentWindow()
        await shown.onThemeChanged(({ payload }) => {
          if (this.scheme === 'system') this.prefer(payload)
        })
        if (this.scheme === 'system') this.prefer(await shown.theme())
      })
      .catch((error: unknown) => {
        log('warn', `window appearance: ${error instanceof Error ? error.message : String(error)}`)
      })
  }
  private heardOn: Window | null = null
  private hearOthers() {
    if (this.heardOn === window) return
    this.heardOn = window
    heardElsewhere([STORAGE_KEY, SCHEME_KEY, SETTINGS_KEY, ACCENT_KEY], (key) => {
      if (key === STORAGE_KEY || key === SCHEME_KEY) this.heardChoice()
      else if (key === SETTINGS_KEY) {
        const ended = this.id === this.keptId && this.trying.accent === this.kept.accent
        if (ended) this.trying = without(this.trying, 'accent')
        this.unkept = false
        this.chosen = this.storedDrawers()
        this.paintSettings()
        this.apply()
      } else this.chosenElsewhere()
    })
  }
  private chosenElsewhere() {
    this.readChosen()
    this.listed = this.reload().catch(() => undefined)
  }
  private heardChoice() {
    const saved = storedText(STORAGE_KEY)
    const scheme = storedText(SCHEME_KEY)
    if (saved && saved !== 'null' && !isSchemeChoice(saved)) {
      this.id = saved
      this.keptId = saved
      if (!this.all.some((one) => one.id === saved)) void this.reload().catch(() => undefined)
    }
    if (isSchemeChoice(scheme)) {
      this.scheme = scheme
      this.keptScheme = scheme
    }
    this.apply()
  }
  private storedDrawers(): ChosenSettings {
    return this.withOldAccent(storedSettings())
  }
  private unkept = false
  private get writtenDrawers(): ChosenSettings {
    return stored(SETTINGS_KEY) === null || this.unkept ? this.chosen : this.storedDrawers()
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
  wornSheet(): Promise<string> {
    return Promise.resolve(this.sheetOf(this.active))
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
  private readChosen() {
    this.readChoice()
    this.chosen = this.withOldAccent(this.ownValues(storedSettings()))
    this.trying = {}
  }
  private withOldAccent(drawers: ChosenSettings): ChosenSettings {
    const accent = storedText(ACCENT_KEY)
    if (accent === null || drawers[SHARED]?.accent !== undefined) return drawers
    return { ...drawers, [SHARED]: { ...drawers[SHARED], accent } }
  }
  private restoreSettings(first: boolean, unwritten: boolean) {
    const drawers = this.storedDrawers()
    const app = drawers[SHARED]
    if (app) {
      const own = new Set(appSettings().map((one) => one.id))
      const kept = Object.fromEntries(Object.entries(app).filter(([id]) => own.has(id)))
      if (Object.keys(kept).length !== Object.keys(app).length) {
        drawers[SHARED] = kept
        keepJson(SETTINGS_KEY, drawers)
      }
    }
    this.giveAccent(drawers, first, unwritten)
    this.chosen = drawers
    this.trying = {}
  }
  private giveAccent(drawers: ChosenSettings, first: boolean, unwritten: boolean) {
    const held = drawers[SHARED]?.accent
    const given = storedText(GIVEN_KEY) ?? (unwritten && storedText(ACCENT_KEY) === null ? GIVEN_BEFORE : '')
    const stillGiven = held === undefined ? first : held === given
    if (stillGiven && held !== FIRST_LOOK.accent) {
      drawers[SHARED] = { ...drawers[SHARED], accent: FIRST_LOOK.accent }
      keepJson(SETTINGS_KEY, drawers)
    }
    keep(GIVEN_KEY, stillGiven ? FIRST_LOOK.accent : '')
  }
  private chose(): boolean {
    return storedText(STORAGE_KEY) !== null && this.id !== DEFAULT_ID
  }
  private readChoice(): boolean {
    const saved = storedText(STORAGE_KEY)
    const chosen = storedText(SCHEME_KEY)
    const id = !saved || saved === 'null' || isSchemeChoice(saved) ? DEFAULT_ID : saved
    const first = id === DEFAULT_ID && !(saved && storedText(MOVED_KEY))
    this.scheme = isSchemeChoice(chosen) ? chosen : isSchemeChoice(saved) ? saved : 'system'
    this.keptScheme = this.scheme
    this.id = first ? FIRST_LOOK.theme : id
    this.keptId = this.id
    return first
  }
  private restoreChoice(): boolean {
    const first = this.readChoice()
    keep(SCHEME_KEY, this.scheme)
    keep(MOVED_KEY, 'yes')
    if (first) forget(STORAGE_KEY)
    else keep(STORAGE_KEY, this.id)
    return first
  }
  private offerTheContrastTheme() {
    if (storedText(OFFERED_KEY) || !window.matchMedia(MORE).matches) return
    keep(OFFERED_KEY, 'yes')
    if (this.chose()) return
    this.offerContrast = true
    this.wearId(CONTRAST_THEME)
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
    const kept = this.wornAs(this.keptId)
    if (kept !== this.keptId) this.keepId(kept)
    const worn = this.wornAs(this.id)
    if (worn !== this.id) this.wearId(worn)
    else if (this.all.some((theme) => theme.id === this.id)) this.apply()
    else if (atLaunch) this.wearId(DEFAULT_ID)
    else this.select(DEFAULT_ID)
    await this.loadCustom()
  }
  private async loadCustom() {
    const css = await customSheet().catch(() => '')
    styleTag(CUSTOM_ID, css.trim() && everySurface(css))
  }
  select(id: string) {
    this.wearId(id)
    this.tellPicked()
  }
  private wearId(id: string) {
    this.id = id
    this.keepId(id)
    this.apply()
  }
  private keepId(id: string) {
    this.keptId = id
    if (this.owns) keep(STORAGE_KEY, id)
  }
  readonly kept = $derived({
    id: this.keptId,
    scheme: this.keptScheme,
    accent: String(valueOf(accentSetting(), this.chosen[SHARED]?.accent)),
  })
  picked(run: () => void): () => void {
    this.pickers.add(run)
    return () => this.pickers.delete(run)
  }
  rewore(run: () => void): () => void {
    this.wearers.add(run)
    return () => this.wearers.delete(run)
  }
  private tellPicked() {
    for (const run of this.pickers) run()
  }
  look(): Look {
    const file = this.files.find((one) => one.id === this.keptId)
    const css = file?.css === undefined ? '' : file.stamp ? stamped(file.stamp, file.css) : file.css
    return { theme: this.keptId, scheme: this.keptScheme, values: this.chosen, css }
  }
  async wearLook(look: Look) {
    const id = await this.reachable(look)
    const values = this.ownValues(look.values)
    if (id === this.keptId && look.scheme === this.keptScheme && JSON.stringify(values) === JSON.stringify(this.chosen))
      return
    this.chosen = values
    this.unkept = !keepJson(SETTINGS_KEY, values)
    keep(GIVEN_KEY, '')
    this.keptScheme = look.scheme
    keep(SCHEME_KEY, look.scheme)
    keep(MOVED_KEY, 'yes')
    this.scheme = look.scheme
    this.trying = {}
    this.wearId(id)
    for (const run of this.wearers) run()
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
    const here = () => this.all.some((one) => one.id === worn())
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
  private ownValues(values: ChosenSettings): ChosenSettings {
    const own = new Set(appSettings().map((one) => one.id))
    const app = values[SHARED]
    if (!app) return values
    return {
      ...values,
      [SHARED]: Object.fromEntries(Object.entries(app).filter(([id]) => own.has(id))),
    }
  }
  preview(id: string, scheme: SchemeChoice, accent: string) {
    const tried = Object.keys(this.trying)
    if (this.id === id && this.scheme === scheme && tried.length === 1 && this.trying.accent === accent) return
    this.id = id
    this.scheme = scheme
    this.trying = { accent }
    this.apply(false)
  }
  readonly switchable = $derived(this.active.variants.length > 1)
  offers(choice: SchemeChoice): boolean {
    return this.switchable || choice === this.current
  }
  readonly shown = $derived<SchemeChoice>(this.switchable ? this.scheme : this.current)
  setScheme(choice: SchemeChoice) {
    if (!this.offers(choice)) return
    this.scheme = choice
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
      this.settings.map((one) => [
        one.id,
        valueOf(one, this.trying[one.id] ?? this.chosen[this.drawerOf(one)]?.[one.id]),
      ]),
    ),
  )
  keptFor(owner: string, id: string): ThemeValue | undefined {
    return this.chosen[owner]?.[id]
  }
  setFor(drawer: string, id: string, value: ThemeValue) {
    if (drawer === this.id || drawer === SHARED) {
      const setting = this.settings.find((one) => one.id === id)
      if (setting && this.drawerOf(setting) === drawer) {
        this.set(id, value)
        return
      }
    }
    this.keepValue(drawer, id, value)
    this.tellPicked()
  }
  private keepValue(drawer: string, id: string, value: ThemeValue) {
    const held = this.writtenDrawers
    this.chosen = { ...held, [drawer]: { ...held[drawer], [id]: value } }
    this.unkept = !keepJson(SETTINGS_KEY, this.chosen)
  }
  set(id: string, value: ThemeValue) {
    const setting = this.settings.find((one) => one.id === id)
    if (!setting) return
    this.keepValue(this.drawerOf(setting), id, value)
    this.trying = without(this.trying, id)
    if (id === 'accent') keep(GIVEN_KEY, '')
    this.paintSettings()
    if (setting.reapplies === true) this.apply()
    this.tellPicked()
  }
  get previewing(): boolean {
    return Object.entries(this.trying).some(([id, value]) => {
      const setting = this.settings.find((one) => one.id === id)
      if (!setting) return false
      return valueOf(setting, value) !== valueOf(setting, this.chosen[this.drawerOf(setting)]?.[id])
    })
  }
  try(id: string, value: ThemeValue) {
    if (this.trying[id] === value) return
    this.trying = { ...this.trying, [id]: value }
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
  private apply(kept = true) {
    kept &&= this.owns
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
        .then((css) => this.wear(applying === this.applied ? css : null, kept))
        .catch(() => this.wear(applying === this.applied ? '' : null, kept))
    }
    if (this.owns) this.wearAround(theme, kept)
    this.paintSystemBars()
    if (kept) rememberGround()
  }
  private wearAround(theme: ThemeInfo, kept: boolean) {
    if (theme.pictured === true) this.wakeWallpaper()
    this.followWhatIsOpen(theme.id === GLASS_THEME, kept)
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
  private wear(css: string | null, kept: boolean) {
    if (css === null) return
    this.inject(css)
    if (isDesktop && this.owns) void invoke('wear_page_styles', { css }).catch(() => undefined)
    const sheet = css.replace(STAMP_LINE, '')
    if (sheet !== this.sheet && (this.wearing !== this.id || !declares(sheet))) this.declared = []
    this.wearing = this.id
    this.sheet = sheet
    this.paintSettings()
    this.paintSystemBars()
    if (kept) this.keepSheet(css)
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
    if (earlySheet()?.css !== css) keepJson(SHEET_KEY, { id: theme.id, css })
  }
  private async readDeclarations(css: string) {
    const applying = this.applied
    const { declaredIn, readProperty } = await import('./declared')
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
    this.paintWindow()
  }
  private toldWindow: Scheme | null | undefined = undefined
  private paintWindow() {
    if (!isDesktop || !this.owns || platform() !== 'macos') return
    const told = this.scheme === 'system' ? null : this.current
    if (told === this.toldWindow) return
    this.toldWindow = told
    void import('@tauri-apps/api/window')
      .then(async ({ getCurrentWindow }) => {
        await getCurrentWindow().setTheme(told)
        if (told === null && this.scheme === 'system') this.prefer(await getCurrentWindow().theme())
      })
      .catch((error: unknown) => {
        log('warn', `window appearance: ${error instanceof Error ? error.message : String(error)}`)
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
