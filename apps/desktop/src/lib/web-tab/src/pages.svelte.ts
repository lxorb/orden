import { providePort, unawaited, untilLoaded } from '@orden/contracts'
import { door } from '@orden/markdown/door'
import { landed } from '../../theme/src/api'
import { replay } from '../../ui-kit/src/api'
import {
  isNumber,
  isRecord,
  isString,
  Kept,
  type KeyFor,
  recordOf,
  storedText,
  invoke,
  isDesktop,
} from '../../platform/src/api'
import { isExtensionPage, isWebAddress, keysOf } from '@orden/scan/web-address'
import type { NotArrived } from './heard'
import { Latest } from './latest'
import { placeOf, placeKept } from './place'
import {
  awayFrom,
  type Foot,
  type Hold,
  type Life,
  type LifeEvent,
  next,
  NONE,
  type Layering,
  type Light,
  lightOf,
  meets,
  NOTHING,
  type Over,
  type Placement,
  placementOf,
  type Rect,
  type Room,
  type Stand,
  type Veil,
  veilOver,
  type Watch,
  watchOf,
} from './placing'
import type { Upgrade } from './upgrade'
import type { HalfTyped } from '@orden/scan/typed'

const history = door(() => untilLoaded(() => import('./visited').then((module) => module.visited)))
const stores = door(() => untilLoaded(() => import('./web-data.svelte')))
function dropped(): Promise<typeof import('./dropped')> {
  return import('./dropped')
}
const still = door(() => untilLoaded(() => import('./still')))
const sleeping = door(() => untilLoaded(() => import('./sleeping')))
const listeners = door(() =>
  untilLoaded(() =>
    Promise.all([
      import('../../windows/src/api'),
      still(),
      import('./asked.svelte'),
      import('./pointed'),
      import('./keys'),
      import('./downloads.svelte'),
      import('./heard'),
      import('@tauri-apps/api/window'),
    ]),
  ),
)
const SHOT_KEEPS = 400
const LOOK_WAITS = 500
const BLANK_WAITS = 3000
const ARRIVES = 3000
const COVERED_RESTS = 30_000
export function sceneOf(page: Page, pane: Rect | null = page.pane): string {
  return JSON.stringify([page.url, page.at, pane?.width, pane?.height, globalThis.devicePixelRatio])
}
let layering: Layering = 'hollows'
function layered(said: unknown): void {
  layering = said === true ? 'cut' : 'hollows'
}
interface Looked {
  url: string
  x: number
  y: number
  trail: string[]
  at: number
  edited?: boolean | null
}
interface Clipped {
  url: string
  title: string
  html: string
}
export type Step = 'back' | 'forward' | 'reload' | 'fresh' | 'stop'
export type Framing = 'card' | 'frame'
interface Opening {
  tab: string
  url: string
  behind: boolean
}
export async function chooseTab(tab: string): Promise<void> {
  const { workspace } = await untilLoaded(() => import('../../workspace/src/api'))
  const one = workspace.tabs.find((each) => each.id === tab)
  if (!one || workspace.activeTabId === tab || workspace.showing(one.paneId)?.id !== tab) return
  workspace.activate(tab)
}
export function cardCorner(within?: Element | null): Foot {
  if (typeof document === 'undefined') return [0, 0]
  const card = within?.closest('[data-pane]')
  if (card) {
    const { borderBottomLeftRadius, borderBottomRightRadius } = getComputedStyle(card)
    return [parseFloat(borderBottomLeftRadius) || 0, parseFloat(borderBottomRightRadius) || 0]
  }
  const panes = document.querySelector('main') ?? document.documentElement
  const round = parseFloat(getComputedStyle(panes).getPropertyValue('--card-radius')) || 0
  return [round, round]
}
export function readOpening(said: unknown): Opening | null {
  if (!isRecord(said) || !isString(said.tab) || !isString(said.url)) return null
  return isWebAddress(said.url) || isExtensionPage(said.url)
    ? { tab: said.tab, url: said.url, behind: said.behind === true }
    : null
}
export class Page {
  url = $state<string | null>(null)
  title = $state('')
  halfTyped: HalfTyped | null = null
  keyboard: 'address' | 'page' | null = null
  seen = false
  icon = $state<string | null>(null)
  kept = $state<string | null>(null)
  arriving = Infinity
  back = $state(false)
  forward = $state(false)
  life = $state.raw<Life>(NONE)
  become(event: LifeEvent): void {
    this.life = next(this.life, event)
  }
  get live(): boolean {
    return this.life.at === 'live'
  }
  get loading(): boolean {
    return 'loading' in this.life && this.life.loading
  }
  get frozen(): boolean {
    return this.life.at === 'live' && this.life.frozen
  }
  get standing(): boolean {
    return 'going' in this.life && this.life.going === null
  }
  get blank(): boolean {
    return 'painted' in this.life && !this.life.painted
  }
  framing = $state<Framing>('card')
  opening: Promise<void> | null = null
  room: Room | null = null
  placing: Latest | null = null
  sent: Placement | null = null
  said = ''
  upgrade: Upgrade | null = null
  typing: 'no' | 'yes' | 'moved' = 'no'
  shot = $state<string | null>(null)
  under = $state.raw<{ picture: string; scene: string } | null>(null)
  get grounded(): boolean {
    const pane = this.room?.pane ?? null
    return !!this.under && this.under.picture === this.shot && this.under.scene === sceneOf(this, pane)
  }
  shotAt = 0
  shooting: Promise<void> | null = null
  watched: Watch = 'none'
  drawn = Promise.resolve()
  stirred = true
  blanking: ReturnType<typeof setTimeout> | undefined
  shown = false
  path: string | null = null
  at = $state<string | null>(null)
  landed: string | null = null
  titled = false
  own: string | null = null
  get home(): string | null {
    return this.inPrivate ? null : this.own
  }
  pane: Rect | null = null
  notice = $state<string | null>(null)
  unplayable = $state(false)
  blocked = $state<string | null>(null)
  looked = Date.now()
  resting: ReturnType<typeof setTimeout> | undefined
  lulling = Promise.resolve()
  edited: boolean | null = null
  heard = 0
  inPrivate = false
  rehousing = Promise.resolve()
  marked(icon: string) {
    this.icon = icon || null
    if (icon && Date.now() <= this.arriving) this.kept = icon
  }
  loaded(loading: boolean) {
    this.arriving = loading ? Infinity : Date.now() + ARRIVES
  }
  stand: Stand = 'out'
  light: Light = 'lit'
  veil: Veil = 'no'
  get onScreen(): boolean {
    return this.stand === 'in'
  }
  get wanted(): boolean {
    return this.stand === 'in' || this.stand === 'coming'
  }
  lent = false
  dozing = false
  nodding: ReturnType<typeof setTimeout> | undefined
  playing = $state(false)
  muted = $state(false)
  filling = $state(false)
  zoom = $state(1)
  find = $state({ open: false, query: '', count: 0, at: -1 })
}
const mayLose = (page: Page): boolean => page.edited !== false || page.loading
class Pages {
  private readonly held = new Map<string, Page>()
  private readonly gone = new Set<string>()
  private readonly closing = new Map<string, Promise<unknown>>()
  private listening: Promise<void> | null = null
  readonly arriving = new Set<{ pane: Rect; done: Promise<void> }>()
  each(): [string, Page][] {
    return [...this.held.entries()]
  }
  peek(tabId: string): Page | undefined {
    return this.held.get(tabId)
  }
  of(tabId: string): Page {
    const found = this.held.get(tabId)
    if (found) return found
    if (this.gone.has(tabId)) return new Page()
    void this.listen()
    const made = new Page()
    this.held.set(tabId, made)
    return made
  }
  iconOf(tabId: string): string | null {
    return this.held.get(tabId)?.icon ?? null
  }
  loadingOf(tabId: string): boolean {
    return this.held.get(tabId)?.loading ?? false
  }
  lentOf(tabId: string): boolean {
    return this.held.get(tabId)?.lent ?? false
  }
  async losing(tabId: string): Promise<boolean> {
    const page = this.held.get(tabId)
    if (!page?.live) return false
    await this.look(tabId)
    return mayLose(page)
  }
  addressOf(tabId: string): string | null {
    return this.held.get(tabId)?.url ?? null
  }
  typedInto(tabId: string): boolean {
    return (this.held.get(tabId)?.halfTyped ?? null) !== null
  }
  show(tabId: string, url: string, pane: Rect, over: Over = NOTHING): Promise<void> {
    const done = this.showing(tabId, url, { ...over, pane })
    if (!this.held.get(tabId)?.live) return done
    const one = { pane, done }
    this.arriving.add(one)
    void done.finally(() => this.arriving.delete(one))
    return done
  }
  private async showing(tabId: string, url: string, room: Room): Promise<void> {
    this.gone.delete(tabId)
    const page = this.of(tabId)
    this.wake(page)
    page.url ??= url
    page.stand = 'in'
    page.room = room
    this.cover(page)
    if (!isDesktop) {
      page.become({ to: 'open', url })
      page.become({ to: 'opened', store: null })
      return
    }
    await this.listen()
    if (page.life.at === 'over' || page.opening || this.held.get(tabId)?.onScreen !== true) return
    if (!page.live) return this.build(tabId, page)
    await this.thaw(tabId)
    await this.settle(tabId, page)
    if (page.veil === 'asked') unawaited(this.veiled(tabId, page))
  }
  private cover(page: Page): void {
    const covered = this.still || page.room?.dimmed === true
    page.veil = veilOver(page.veil, covered, page.sent?.visible === true && !page.sent.away)
  }
  private async veiled(tabId: string, page: Page, held = false): Promise<void> {
    await (await still()).stoodIn(this, tabId, page, held)
  }
  private opens(page: Page, work: Promise<unknown>): Promise<void> {
    const opened = () => {
      page.opening = null
    }
    page.opening = work.then(opened, opened)
    return page.opening
  }
  async build(tabId: string, page: Page): Promise<void> {
    if (!page.room) return
    await this.opens(page, this.open(tabId, page, page.room.pane))
    const { life } = page
    if (this.held.get(tabId) !== page) return page.live ? this.closed(tabId, page, { to: 'close' }, false) : undefined
    if (life.at === 'none') return this.build(tabId, page)
    if (life.at !== 'live') return
    page.url = life.going ?? page.url
    if (page.home !== life.store) {
      await this.reopen(tabId, page, () => true)
      return
    }
    if (life.going !== null) unawaited(this.go(tabId, life.going, page.upgrade))
    if (page.onScreen || page.lent) await this.settle(tabId, page)
    else this.hide(tabId)
  }
  private async shut(tab: string, keep: boolean): Promise<void> {
    const closed = Promise.all([this.closing.get(tab), invoke('web_close', { tab, keep }).catch(() => undefined)])
    const going = closed.then(async () => {
      ;(await import('./asked.svelte')).asked.forget(tab)
      const { passOn } = await import('../../gates/src/api')
      if (!this.held.has(tab) && passOn()) (await import('../../pass-sync/src/api')).autofill.forget(tab)
    })
    this.closing.set(tab, going)
    await going
    if (this.closing.get(tab) === going) this.closing.delete(tab)
    unawaited(untilLoaded(dropped).then((one) => one.sweep()))
  }
  private async open(tabId: string, page: Page, pane: Rect) {
    page.pane = pane
    try {
      await this.closing.get(tabId)
      const { ownStore, webData } = await stores()
      await webData.merged()
      const pass = (await import('../../gates/src/api')).passOn()
      const ground = (await still()).groundNow()
      const kept = placeOf(page.path)
      const here = kept?.url === page.url ? kept : null
      const trail = here?.trail ?? []
      clearTimeout(page.blanking)
      page.shown = false
      page.sent = null
      page.light = 'lit'
      page.watched = 'none'
      const store = page.home
      page.become({ to: 'open', url: page.url })
      const said = await invoke<boolean | 'hollows' | undefined>('web_open', {
        tab: tabId,
        url: page.url,
        pane: awayFrom(pane).pane,
        ground,
        revived: { place: here && { x: here.x, y: here.y }, trail, at: here?.at ?? Math.max(0, trail.length - 1) },
        profile: { store: ownStore(store), private: page.inPrivate, pass },
      })
      layered(said)
      page.become({ to: 'opened', store })
      if (!page.live) {
        await this.shut(tabId, true)
        return
      }
      page.blanking = setTimeout(() => this.painted(tabId, page), BLANK_WAITS)
      unawaited(this.bound())
    } catch {
      await this.shut(tabId, false)
      page.become({ to: 'failed' })
    }
  }
  painted(tabId: string, page: Page): void {
    clearTimeout(page.blanking)
    if (page.light === 'waking') page.light = 'lit'
    else if (page.blank) page.become({ to: 'painted' })
    else return
    void this.settle(tabId, page)
  }
  private placementOf(page: Page): Placement | null {
    const { room, blank, stand, light, lent, veil, dozing, grounded } = page
    return placementOf({ room, blank, stand, light, lent, hold: this.hold, veil, dozing, grounded, layering })
  }
  private doze(tabId: string, page: Page, covered: boolean): void {
    if (covered === (page.nodding !== undefined)) return
    clearTimeout(page.nodding)
    page.nodding = undefined
    page.dozing = false
    if (!covered) return
    page.nodding = setTimeout(() => {
      page.dozing = true
      void this.settle(tabId, page)
    }, COVERED_RESTS)
  }
  settle(tabId: string, page: Page): Promise<void> {
    page.placing ??= new Latest(() => this.send(tabId, page))
    return page.placing.put()
  }
  private async send(tabId: string, page: Page): Promise<void> {
    if (!page.live || this.held.get(tabId) !== page) return
    const { room, onScreen } = page
    const one = this.placementOf(page)
    if (!one || !room) return
    const { pane, visible, frame, cut } = one
    const args = { tab: tabId, pane, visible, frame, cut, corner: one.corner ?? cardCorner() }
    const said = JSON.stringify([args, globalThis.devicePixelRatio])
    if (page.sent && page.said === said) {
      this.watch(tabId, page)
      return
    }
    page.sent = one
    page.said = said
    try {
      layered(await invoke<boolean | 'hollows' | undefined>('web_place', args))
    } catch (error) {
      if (page.sent !== one || this.held.get(tabId) !== page) return
      page.sent = null
      if (visible && onScreen) await this.closed(tabId, page, { to: 'close' })
      return
    }
    if (visible && (page.pane?.width !== pane.width || page.pane.height !== pane.height)) page.shot = null
    page.pane = room.pane
    const was = page.light
    page.light = lightOf(was, one)
    if (page.light === 'waking' && was !== 'waking') {
      clearTimeout(page.blanking)
      page.blanking = setTimeout(() => this.painted(tabId, page), BLANK_WAITS)
    }
    page.shown = onScreen && visible
    this.doze(tabId, page, onScreen && cut?.all === true)
    this.watch(tabId, page)
  }
  private watch(tabId: string, page: Page): void {
    const { room, stand, light, veil } = page
    const watch = watchOf({ room, stand, light, hold: this.hold, veil })
    const turned = watch !== page.watched
    page.watched = watch
    if (watch !== 'sharp') page.under = null
    const how = watch === 'none' ? { on: false } : { on: true, sharp: watch === 'sharp' }
    if (turned) void invoke('web_watch_drawing', { tab: tabId, ...how }).catch(() => undefined)
    if (watch === 'none' || watch === 'first' || (page.shot && !turned)) return
    unawaited(watch === 'sharp' ? this.retake(tabId, page) : this.shoot(tabId))
  }
  private hold = $state<Hold>('none')
  get still(): boolean {
    return this.hold !== 'none'
  }
  private inPlace(): [string, Page][] {
    return this.each().filter(([, page]) => isDesktop && page.live && page.onScreen)
  }
  holdStill(): Promise<void> | null {
    this.hold = 'waits'
    const shown = this.inPlace()
    if (shown.length === 0) return null
    const held = shown.map(async ([tabId, page]) => {
      this.cover(page)
      await this.veiled(tabId, page, true)
      unawaited(this.shoot(tabId, true))
    })
    return Promise.all(held).then(() => undefined)
  }
  clearWay(): void {
    this.hold = 'moves'
    for (const [tabId, page] of this.inPlace()) unawaited(this.settle(tabId, page))
  }
  async letGo(): Promise<void> {
    this.hold = 'none'
    const shown = this.inPlace()
    for (const [, page] of shown) this.cover(page)
    await Promise.all(shown.map(([tabId, page]) => this.settle(tabId, page)))
  }
  rouse(tabId: string): void {
    const page = this.held.get(tabId)
    if (!isDesktop || !page?.live || page.stand !== 'out' || !page.room) return
    this.wake(page)
    page.stand = 'coming'
    if (page.sent?.visible !== true) page.light = 'veiled'
    void this.thaw(tabId).then(() => this.settle(tabId, page))
  }
  hide(tabId: string) {
    const page = this.held.get(tabId)
    if (!page) return
    if (page.onScreen) page.stand = 'leaving'
    else if (page.stand === 'coming') page.stand = 'out'
    if (page.light === 'veiled') page.light = 'dark'
    page.looked = Date.now()
    if (!isDesktop) return
    void this.leave(tabId, page)
    unawaited(this.rest(tabId))
  }
  private async leave(tabId: string, page: Page): Promise<void> {
    await Promise.resolve()
    const { room } = page
    const into = [...this.arriving].filter((one) => room && meets(one.pane, room.pane))
    await Promise.allSettled(into.map((one) => one.done))
    if (page.stand === 'leaving') page.stand = 'out'
    await this.settle(tabId, page)
  }
  async rest(tabId: string): Promise<void> {
    await this.look(tabId)
    ;(await sleeping()).rest(this, tabId)
  }
  freeze(tabId: string) {
    const page = this.held.get(tabId)
    if (!isDesktop || !page?.live || page.frozen || page.onScreen || page.lent) return
    page.become({ to: 'frozen', on: true })
    void sleeping().then((one) => one.lull(this, tabId, page))
  }
  async thaw(tabId: string): Promise<void> {
    const page = this.held.get(tabId)
    if (!page?.frozen) return page?.lulling
    this.wake(page)
    page.become({ to: 'frozen', on: false })
    const thawed = (await sleeping()).lull(this, tabId, page)
    if (!page.onScreen) unawaited(this.rest(tabId))
    return thawed
  }
  retime() {
    for (const [id, page] of this.held) if (!page.onScreen) void this.rest(id)
    void this.bound()
  }
  async park(tabId: string, may: (page: Page) => boolean = () => true): Promise<void> {
    const page = this.held.get(tabId)
    if (!page?.live) return
    await this.look(tabId)
    if (this.held.get(tabId)?.live !== true || !may(page)) return
    await this.closed(tabId, page, { to: 'close' })
  }
  private closed(tabId: string, page: Page, event: LifeEvent, keep = true): Promise<void> {
    page.become(event)
    page.playing = false
    page.sent = null
    clearTimeout(page.resting)
    this.doze(tabId, page, false)
    return this.shut(tabId, keep)
  }
  async ended(tabId: string, failure: NotArrived | null = null): Promise<void> {
    const page = this.held.get(tabId)
    if (!page || !('loading' in page.life)) return
    page.back = false
    page.forward = false
    page.shot = null
    if (page.live) await this.closed(tabId, page, { to: 'over', failure })
    else page.become({ to: 'over', failure })
  }
  async failed(tabId: string, not: NotArrived): Promise<void> {
    const page = this.held.get(tabId)
    if (!page || !('loading' in page.life)) return
    if (isWebAddress(not.url) && page.standing) page.url = not.url
    await this.ended(tabId, { ...not, url: page.url ?? not.url })
  }
  private async look(tabId: string): Promise<void> {
    const page = this.held.get(tabId)
    if (!page?.live || page.frozen) return
    const said = await this.whereIs(tabId)
    page.edited = said?.edited ?? null
    if (!said || !page.path || page.inPrivate) return
    placeKept(page.path, {
      url: said.url,
      x: said.x,
      y: said.y,
      trail: said.trail,
      at: said.at,
    })
  }
  private async whereIs(tabId: string): Promise<Looked | null> {
    if (this.held.get(tabId)?.frozen) return null
    return Promise.race([
      this.ask<Looked>(tabId, 'web_look'),
      new Promise<null>((go) => setTimeout(() => go(null), LOOK_WAITS)),
    ])
  }
  async stepAddress(tabId: string, by: -1 | 1): Promise<string | null> {
    const said = await this.whereIs(tabId)
    return said?.trail[said.at + by] ?? null
  }
  async shoot(tabId: string, quick = false): Promise<void> {
    const page = this.held.get(tabId)
    if (!isDesktop || !page?.live || !page.shown) return
    if (page.shot && Date.now() - page.shotAt < SHOT_KEEPS) return
    await this.retake(tabId, page, quick)
  }
  retake(tabId: string, page: Page, quick = false): Promise<void> {
    page.shooting ??= this.photograph(tabId, page, quick).finally(() => (page.shooting = null))
    return page.shooting
  }
  private async photograph(tabId: string, page: Page, quick: boolean): Promise<void> {
    const taken = { scene: sceneOf(page), at: Date.now() }
    const asked = invoke<string | null>('web_shot', quick ? { tab: tabId, quick } : { tab: tabId })
    const picture = await asked.catch(() => null)
    if (picture) await (await still()).pictured(this, tabId, page, { ...taken, picture })
  }
  private unpicture(tabId: string, page: Page): void {
    page.shot = null
    void this.settle(tabId, page)
  }
  freshen(tabId: string): void {
    const page = this.held.get(tabId)
    if (!page || (page.shot && Date.now() - page.shotAt < SHOT_KEEPS)) return
    this.unpicture(tabId, page)
    void this.shoot(tabId)
  }
  private wake(page: Page) {
    clearTimeout(page.resting)
    page.resting = undefined
    page.looked = Date.now()
    page.edited = null
  }
  private async bound(): Promise<void> {
    ;(await sleeping()).bound(this)
  }
  private async ask<T>(tabId: string, command: string, more: Record<string, unknown> = {}): Promise<T | null> {
    if (!isDesktop || !this.held.get(tabId)?.live) return null
    return invoke<T>(command, { tab: tabId, ...more }).catch(() => null)
  }
  typing(tabId: string, on: boolean) {
    const page = this.held.get(tabId)
    if (!page) return
    if (!on && page.typing === 'moved' && page.at) page.url = page.at
    if (!on || page.typing === 'no') page.typing = on ? 'yes' : 'no'
  }
  async go(tabId: string, url: string, upgrade: Upgrade | null = null): Promise<void> {
    const page = this.of(tabId)
    if (!isWebAddress(url)) return
    if (page.typing === 'moved') page.typing = 'yes'
    page.upgrade = upgrade
    page.url = url
    page.become({ to: 'go', url })
    page.title = ''
    page.icon = null
    this.unpicture(tabId, page)
    if (!isDesktop) {
      unawaited(this.saw(tabId, url, ''))
      return
    }
    await this.ask(tabId, 'web_navigate', { url })
  }
  async step(tabId: string, step: Step, by = 1): Promise<void> {
    const page = this.held.get(tabId)
    if (page?.life.at === 'over' && (step === 'reload' || step === 'fresh')) {
      page.become({ to: 'again' })
      return
    }
    if (page?.live) page.upgrade = null
    await this.ask(tabId, 'web_step', { step, by })
  }
  async trail(tabId: string): Promise<{ urls: string[]; at: number }> {
    const [urls, at] = (await this.ask<[string[], number]>(tabId, 'web_trail')) ?? [[], 0]
    return { urls, at }
  }
  async zoom(tabId: string, factor: number): Promise<void> {
    await this.ask(tabId, 'web_zoom', { factor })
  }
  async print(tabId: string): Promise<void> {
    await this.ask(tabId, 'web_print')
  }
  read(tabId: string, selection: boolean): Promise<Clipped | null> {
    return this.ask<Clipped>(tabId, 'web_clip', { selection })
  }
  private async saw(tabId: string, url: string, title: string): Promise<void> {
    if (this.held.get(tabId)?.inPrivate) return
    const [visited, { webData }] = await Promise.all([history(), stores()])
    visited.saw(webData.history(), tabId, url, title)
  }
  apart(): string[] {
    return [...this.held.values()].map((page) => page.own).filter((one) => one !== null)
  }
  keepsOwn(tabId: string, own: string | null): void {
    const page = this.held.get(tabId)
    if (!page || page.own === own) return
    if (page.live) void this.rehouse(tabId, own)
    else page.own = own
  }
  rehouse(tabId: string, own: string | null): Promise<void> {
    const page = this.held.get(tabId)
    if (!page) return Promise.resolve()
    page.own = own
    const moving = page.rehousing.then(() => this.moved(tabId, page))
    page.rehousing = moving.catch(() => undefined)
    return moving
  }
  private async moved(tabId: string, page: Page): Promise<void> {
    if (this.held.get(tabId) !== page || page.life.at !== 'live' || page.opening) return
    if (page.home === page.life.store) return
    if (!(await this.reopen(tabId, page, (one) => !mayLose(one)))) return
    page.notice = page.own ? 'This note keeps its own web data now' : 'Back on the shared web data'
  }
  private async reopen(tabId: string, page: Page, may: (page: Page) => boolean): Promise<boolean> {
    await this.opens(page, this.park(tabId, may))
    if (page.live) {
      await this.settle(tabId, page)
      return false
    }
    const wanted = page.life.at === 'none' && (page.onScreen || page.lent) && page.url
    if (wanted && this.held.get(tabId) === page) await this.build(tabId, page)
    return true
  }
  forget(tabId: string) {
    this.gone.add(tabId)
    const page = this.held.get(tabId)
    if (!page) return
    clearTimeout(page.resting)
    void untilLoaded(history).then((visited) => visited.left(tabId))
    this.asked.delete(tabId)
    if (page.inPrivate) void untilLoaded(() => import('./sites')).then(({ forgetAside }) => forgetAside(tabId))
    if (!isDesktop || !page.live) this.drop(tabId)
    else void this.look(tabId).then(() => this.drop(tabId))
  }
  private drop(tabId: string): void {
    this.held.delete(tabId)
    if (!this.each().some(([, page]) => page.inPrivate)) {
      void untilLoaded(() => import('./permissions.svelte')).then(({ grants }) => grants.leftPrivate())
    }
    if (isDesktop) void this.shut(tabId, false)
  }
  keepOnly(ids: readonly string[]) {
    const kept = new Set(ids)
    for (const tabId of [...this.held.keys()]) if (!kept.has(tabId)) this.forget(tabId)
  }
  private readonly asked = new Map<string, string>()
  openBlocked(tabId: string): void {
    const page = this.held.get(tabId)
    const url = page?.blocked
    if (!page || !url) return
    page.blocked = null
    void this.openAsked({ tab: tabId, url, behind: false })
  }
  private async openAsked(said: Opening): Promise<void> {
    const { workspace } = await untilLoaded(() => import('../../workspace/src/api'))
    const opened = workspace.openPage(said.url, said.behind ? 'behind' : 'front', said.tab)
    if (opened !== null) this.asked.set(opened, said.tab)
  }
  private async downloaded(tabId: string): Promise<void> {
    const page = this.held.get(tabId)
    const opener = this.asked.get(tabId)
    if (opener === undefined || !page || page.titled) return
    const { closeItself } = await untilLoaded(() => import('./self-close'))
    await closeItself(tabId, opener)
  }
  private async listen(): Promise<void> {
    if (!isDesktop || typeof window === 'undefined') return
    const [windows, stills, asks, pointed, keys, loads, news] = await listeners()
    this.listening ??= (async () => {
      unawaited(untilLoaded(dropped).then((one) => one.sweep()))
      const { hearHere: listen } = windows
      const hear = (name: string, take: (page: Page, said: Record<string, unknown>, tab: string) => void) =>
        listen(name, ({ payload }) => {
          if (!isRecord(payload) || !isString(payload.tab)) return
          const page = this.held.get(payload.tab)
          if (page) take(page, payload, payload.tab)
        })
      await hear('orden://web-open', (_, payload) => {
        const said = readOpening(payload)
        if (said) void this.openAsked(said)
      })
      await hear('orden://web-chosen', (_, __, tab) => void chooseTab(tab))
      await hear('orden://web-blocked', (page, payload) => {
        page.blocked = readOpening(payload)?.url ?? page.blocked
      })
      await hear('orden://web-drew', (page, { picture }, tab) => {
        if (page.light === 'waking') this.painted(tab, page)
        else if (isString(picture)) void stills.drew(this, tab, picture)
      })
      await hear('orden://web-painted', (page, _, tab) => {
        this.painted(tab, page)
      })
      stills.watchGround()
      await asks.hearAsks(listen)
      pointed.watchOver()
      await listen('orden://web-pointer', (event) => {
        pointed.pointerMoved(event.payload, (tab) => {
          const page = this.held.get(tab)
          if (page) page.stirred = true
          return page?.shown ? page.pane : null
        })
      })
      await listen('orden://web-key', (event) => {
        const one = keys.readPressed(event.payload)
        if (!one) return
        for (const [, page] of this.held) if (page.shown) page.stirred = true
        replay(one)
      })
      const { downloads, readDownload } = loads
      await listen('orden://web-download', (event) => {
        const said = readDownload(event.payload)
        if (said && downloads.heard(said)) void this.downloaded(said.tab)
      })
      unawaited(downloads.load())
      await hear('orden://web-icon', (page, { icon }) => {
        if (!isString(icon)) return
        page.marked(icon)
        if (!icon) return
        const { path, title } = page
        const at = page.at ?? page.url
        if (!page.inPrivate) {
          void untilLoaded(() => import('./favicons')).then((one) => one.saw(at, icon))
          void untilLoaded(() => import('../../icons/src/api').then((one) => one.siteIconSet())).then((one) =>
            one.siteIcons.saw(at, title, icon),
          )
        }
        if (path) {
          void untilLoaded(() => Promise.all([import('./favicons'), import('../../marks/src/api')])).then(
            ([one, files]) => one.saw(files.addressOf(path), icon),
          )
        }
      })
      await news.listening(
        listen,
        (tab) => this.held.get(tab),
        (tab, url) => void this.go(tab, url),
        (tab) => void this.ended(tab),
        (tab, not) => void this.failed(tab, not),
      )
      await hear('orden://web-tab', (page, { url, title, back, forward, loading }, tab) => {
        if (!isString(url)) return
        page.stirred = true
        const was = page.loading
        const on = loading === true
        const moved = url !== '' && url !== page.at
        if (moved || (on && !was)) {
          page.unplayable = false
          page.blocked = null
        }
        page.become({ to: 'loading', on })
        if (on !== was) page.loaded(on)
        page.back = back === true
        page.forward = forward === true
        const named = isString(title) ? title : ''
        if (named) {
          page.title = named
          page.titled = true
        }
        if (url) {
          page.at = url
          if (page.standing) {
            if (page.typing === 'no') page.url = url
            else if (url !== page.url) page.typing = 'moved'
          }
          void this.saw(tab, url, named)
        }
        const ended = was && !on
        if (ended) {
          page.landed ??= page.url
          if (page.blank) this.painted(tab, page)
          page.shot = null
        }
        const placed = this.settle(tab, page)
        void (ended ? placed.then(() => this.shoot(tab)) : placed)
        if (on || !(was || moved)) return
        landed(tab)
        void this.rehouse(tab, page.own)
      })
    })()
    return this.listening
  }
}
export const pages = new Pages()
function carried(step: (carry: typeof import('./carry-in')) => void): void {
  if (isDesktop) void untilLoaded(() => import('./carry-in')).then(step)
}
providePort('web.pages', {
  of: (tab) => pages.of(tab),
  tabs: () => pages.each().map(([tab]) => tab),
  addressOf: (tab) => pages.addressOf(tab),
  loadingOf: (tab) => pages.loadingOf(tab),
  lentOf: (tab) => pages.lentOf(tab),
  losing: (tab) => pages.losing(tab),
  reload: (tab) => pages.step(tab, 'reload'),
  park: (tab, hidden) => pages.park(tab, (page) => !hidden || !page.onScreen),
  named: (tab, url, title) => {
    const page = pages.of(tab)
    page.url = url
    page.title = title
  },
  privately: (tab, inPrivate) => {
    pages.of(tab).inPrivate = inPrivate
  },
  typedInto: (tab) => pages.typedInto(tab),
  step: (tab, way) => pages.step(tab, way),
  stepAddress: (tab, by) => pages.stepAddress(tab, by),
  freeze: (tab) => pages.freeze(tab),
  thaw: (tab) => pages.thaw(tab),
  forget: (tab) => pages.forget(tab),
  keepOnly: (tabs) => pages.keepOnly(tabs),
  shoot: (tab) => pages.shoot(tab),
  clip: (tab, selection) => pages.read(tab, selection),
  faviconOf: (url) => favicons.of(url),
  iconOf: (tab) => pages.iconOf(tab),
  holdStill: () => pages.holdStill(),
  clearWay: () => pages.clearWay(),
  letGo: () => pages.letGo(),
  carryIn: (paths) => carried((carry) => carry.carryToPages(paths)),
  carriedIn: () => carried((carry) => carry.carriedToPages()),
  searchHome: async () => (await import('./search-engine.svelte')).searchEngine.home,
  replayKey: (key) => {
    replay(key)
  },
  articleOf: async (page) => {
    const { articleOf } = await import('./note')
    return (await articleOf(page)).html
  },
  clipNote: async (page, on) => {
    const { clipNote } = await import('./note')
    return clipNote(page, on)
  },
})
export const markOf = (id: string): KeyFor<'orden:favicon'> => `orden:favicon:${id}`
export function drawable(picture: string): boolean {
  return picture.length <= 22 * 1024 && /^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/]+=*$/i.test(picture)
}
export type Seen = [picture: string, used: number]
export interface Marks {
  pages: Record<string, Seen>
  sizes: Record<string, number>
}
const isSeen = (one: unknown): one is Seen => Array.isArray(one) && isString(one[0]) && isNumber(one[1])
class Favicons {
  changed = $state(0)
  readonly kept = new Kept('orden:favicons', (saved): Marks => {
    const { pages, sizes } = isRecord(saved) ? saved : {}
    return { pages: recordOf(pages, isSeen), sizes: recordOf(sizes, isNumber) }
  })
  readonly fresh = new Map<string, Seen | null>()
  readonly pictures = new Map<string, string | null>()
  readonly unwritten = new Map<string, string>()
  seen(key: string): Seen | null {
    const fresh = this.fresh.get(key)
    return fresh === undefined ? (this.kept.value.pages[key] ?? null) : fresh
  }
  private picture(id: string): string | null {
    let found = this.pictures.get(id)
    if (found === undefined) {
      const text = storedText(markOf(id))
      found = text !== null && drawable(text) ? text : null
      this.pictures.set(id, found)
    }
    return found
  }
  of(url: string | null | undefined): string | null {
    const keys = this.changed >= 0 ? keysOf(url) : null
    if (!keys) return null
    for (const key of keys) {
      const held = this.seen(key)
      const picture = held ? this.picture(held[0]) : null
      if (!held || !picture) continue
      if (Date.now() - held[1] > 86_400_000) {
        this.fresh.set(key, [held[0], Date.now()])
        void untilLoaded(() => import('./favicons')).then((one) => one.later())
      }
      return picture
    }
    return null
  }
}
export const favicons = new Favicons()
export { siteMark } from '../../marks/src/api'
