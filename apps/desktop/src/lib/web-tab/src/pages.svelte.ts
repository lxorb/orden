import { providePort, unawaited } from '@orden/contracts'
import { door } from '@orden/markdown/door'
import type { Chosen, Gives, Load, Wires } from '../../crate/src/api'
import { landed } from '../../theme/src/api'
import type { Told } from '../../windows/src/api'
import { asks, replay } from '../../ui-kit/src/api'
import {
  isNumber,
  isRecord,
  isString,
  Kept,
  type KeyFor,
  longAgo,
  recordOf,
  sinceNow,
  storedText,
  invoke,
  isDesktop,
  keyboardAgain,
  hearPresses,
} from '../../platform/src/api'
import { isExtensionPage, isWebAddress, keysOf } from '@orden/scan/web-address'
import { placeOf, placeKept } from './place'
import { awayFrom, NOTHING, type Over, type Rect } from './placing'
import { layered, Stage, Staged } from './stage.svelte'
import { settled } from './upgrade'
import type { HalfTyped, Upgrade } from '@orden/scan/typed'

const history = door(() => import('./visited').then((module) => module.visited))
const stores = door(() => import('./web-data.svelte'))
function dropped(): Promise<typeof import('./dropped')> {
  return import('./dropped')
}
const still = door(() => import('./still'))
const sleeping = door(() => import('./sleeping'))
const listeners = door(() =>
  Promise.all([
    import('../../windows/src/api'),
    still(),
    import('./asked.svelte'),
    import('./pointed'),
    import('./downloads.svelte'),
    import('./heard'),
    import('../../workspace/src/api'),
    import('@tauri-apps/api/window'),
  ]),
)
const LOOK_WAITS = 500
const ARRIVES = 3000
export type Step = 'back' | 'forward' | 'reload' | 'fresh' | 'stop'
type Opening = Wires['orden://web-open']
type Workspace = (typeof import('../../workspace/src/api'))['workspace']
function chooseTab(workspace: Workspace, { tab }: Chosen, later: boolean): void {
  const one = workspace.tabs.find((each) => each.id === tab)
  if (later || !one || workspace.showing(one.paneId)?.id !== tab) {
    keyboardAgain()
    return
  }
  asks()
  workspace.activate(tab)
}
const opens = ({ url }: { url: string }): boolean => isWebAddress(url) || isExtensionPage(url)
export type Lost = Extract<Load, { at: 'failed' | 'crashed' }>
interface Up {
  load: Load
  going: string | null
}
export type Life =
  | { at: 'none' }
  | ({ at: 'opening'; url: string | null } & Up)
  | ({ at: 'live'; store: string | null; frozen: boolean } & Up)
  | { at: 'over'; load: Lost }
type LifeEvent =
  | { to: 'open'; url: string | null }
  | { to: 'opened'; store: string | null }
  | { to: 'failed' | 'close' | 'again' }
  | { to: 'over'; load: Lost }
  | { to: 'go'; url: string }
  | { to: 'load'; load: Load }
  | { to: 'frozen'; on: boolean }
const NONE: Life = { at: 'none' }
function next(life: Life, event: LifeEvent): Life {
  const up = life.at === 'opening' || life.at === 'live' ? life : null
  switch (event.to) {
    case 'open':
      return up ?? { at: 'opening', url: event.url, load: { at: 'waiting' }, going: null }
    case 'opened': {
      if (life.at !== 'opening') return life
      const { load, going } = life
      return { at: 'live', store: event.store, frozen: false, load, going }
    }
    case 'failed':
      if (life.at !== 'opening' && life.at !== 'none') return life
      if (life.at === 'opening' && life.going !== null) return NONE
      return { at: 'over', load: { at: 'failed', url: '', why: 'other' } }
    case 'over':
      if (life.at === 'opening' && life.going !== null) return NONE
      return up ? { at: 'over', load: event.load } : life
    case 'close':
      return up ? NONE : life
    case 'again':
      return life.at === 'over' ? NONE : life
    case 'go':
      if (life.at === 'opening') return { ...life, going: event.url === life.url ? null : event.url }
      return up ? { ...up, going: null } : NONE
    case 'load':
      return up ? { ...up, load: event.load } : life
    case 'frozen':
      return life.at === 'live' ? { ...life, frozen: event.on } : life
  }
}
export class Page extends Staged {
  url = $state<string | null>(null)
  title = $state('')
  halfTyped: HalfTyped | null = null
  keyboard: 'address' | null = null
  seen = false
  icon = $state<string | null>(null)
  kept = $state<string | null>(null)
  loadedFor = () => 0
  back = $state(false)
  forward = $state(false)
  life = $state.raw<Life>(NONE)
  become(event: LifeEvent): void {
    this.life = next(this.life, event)
  }
  get live(): boolean {
    return this.life.at === 'live'
  }
  get load(): Load | null {
    return 'load' in this.life ? this.life.load : null
  }
  get loading(): boolean {
    const { load } = this
    return load?.at === 'waiting' || load?.at === 'slow' || (load?.at === 'shown' && load.more)
  }
  get frozen(): boolean {
    return this.life.at === 'live' && this.life.frozen
  }
  get standing(): boolean {
    return 'going' in this.life && this.life.going === null
  }
  opening: Promise<void> | null = null
  upgrade: Upgrade | null = null
  typing: 'no' | 'yes' | 'moved' = 'no'
  path: string | null = null
  at = $state<string | null>(null)
  landed: string | null = null
  titled = false
  own: string | null = null
  get home(): string | null {
    return this.inPrivate ? null : this.own
  }
  notice = $state<string | null>(null)
  unplayable = $state(false)
  blocked = $state<string | null>(null)
  looked = sinceNow()
  resting: ReturnType<typeof setTimeout> | undefined
  lulling = Promise.resolve()
  edited: boolean | null = null
  heard = longAgo
  inPrivate = false
  rehousing = Promise.resolve()
  marked(icon: string) {
    this.icon = icon || null
    if (icon && this.loadedFor() <= ARRIVES) this.kept = icon
  }
  loaded(loading: boolean) {
    this.loadedFor = loading ? () => 0 : sinceNow()
  }
  playing = $state(false)
  muted = $state(false)
  filling = $state(false)
  zoom = $state(1)
  find = $state({ asked: null as object | null, query: '', count: 0, at: -1 })
}
type PageWire = {
  [K in Told]: Wires[K] extends { tab: string } ? K : never
}[Told]
const mayLose = (page: Page): boolean => page.edited !== false || page.loading
class Pages extends Stage {
  private readonly held = new Map<string, Page>()
  private readonly gone = new Set<string>()
  private readonly closing = new Map<string, Promise<unknown>>()
  private listening: Promise<void> | null = null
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
  private turn(tabId: string, page: Page, event: LifeEvent): void {
    page.become(event)
    const up = 'going' in page.life
    if (up !== (page.place.light !== 'none')) this.act(tabId, page, { to: up ? 'open' : 'over' })
  }
  async show(tabId: string, url: string, pane: Rect, over: Over = NOTHING): Promise<void> {
    this.gone.delete(tabId)
    const page = this.of(tabId)
    this.held.delete(tabId)
    this.held.set(tabId, page)
    this.wake(page)
    page.url ??= url
    this.act(tabId, page, { to: 'show', room: { ...over, pane }, still: this.still })
    if (!isDesktop) {
      this.turn(tabId, page, { to: 'open', url })
      this.turn(tabId, page, { to: 'opened', store: null })
      page.become({ to: 'load', load: { at: 'shown', more: false } })
      return
    }
    const { staged } = this
    await this.listen()
    if (page.life.at === 'over' || page.opening || this.held.get(tabId)?.onScreen !== true) return
    if (!page.live) return this.build(tabId, page)
    await this.thaw(tabId)
    await (await staged)?.find((one) => one.page === page)?.settles
    if (page.place.veil === 'asked') unawaited(this.veiled(tabId, page))
  }
  private opens(page: Page, work: Promise<unknown>): Promise<void> {
    const opened = () => {
      page.opening = null
    }
    return (page.opening = work.then(opened, opened))
  }
  async build(tabId: string, page: Page): Promise<void> {
    const { room } = page.place
    if (!room) return
    await this.opens(page, this.open(tabId, page, room.pane))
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
    await this.settle(tabId, page)
    if (!page.wanted && !page.lent) unawaited(this.rest(tabId))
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
    unawaited(dropped().then((one) => one.sweep()))
  }
  private async open(tabId: string, page: Page, pane: Rect) {
    page.pane = pane
    try {
      await this.closing.get(tabId)
      const { ownStore, merged } = await stores()
      await merged()
      const pass = (await import('../../gates/src/api')).passOn()
      const ground = (await still()).groundNow()
      const kept = placeOf(page.path)
      const here = kept?.url === page.url ? kept : null
      const trail = here?.trail ?? []
      page.watched = 'none'
      const { home: store, url } = page
      if (url === null) return
      this.turn(tabId, page, { to: 'open', url })
      const said = await invoke('web_open', {
        tab: tabId,
        url,
        pane: awayFrom(pane).pane,
        ground,
        revived: { place: here && { x: here.x, y: here.y }, trail, at: here?.at ?? Math.max(0, trail.length - 1) },
        profile: { store: ownStore(store), private: page.inPrivate, pass },
      })
      layered(said)
      this.turn(tabId, page, { to: 'opened', store })
      if (!page.live) {
        await this.shut(tabId, true)
        return
      }
      this.act(tabId, page, { to: 'still', on: this.still })
      unawaited(this.bound())
    } catch {
      await this.shut(tabId, false)
      this.turn(tabId, page, { to: 'failed' })
    }
  }
  rouse(tabId: string): void {
    const page = this.held.get(tabId)
    if (!isDesktop || !page?.live || page.wanted || !page.place.room) return
    this.wake(page)
    this.act(tabId, page, { to: 'rouse' })
    unawaited(this.thaw(tabId))
  }
  hide(tabId: string) {
    const page = this.held.get(tabId)
    if (!page) return
    this.act(tabId, page, { to: 'hide' })
    page.looked = sinceNow()
    if (isDesktop) unawaited(this.rest(tabId))
  }
  async rest(tabId: string): Promise<void> {
    await this.look(tabId)
    ;(await sleeping()).rest(this, tabId)
  }
  freeze(tabId: string) {
    const page = this.held.get(tabId)
    if (!isDesktop || !page?.live || page.frozen || page.wanted || page.lent) return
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
  protected lostItsPlace(tabId: string): Promise<void> {
    return this.closed(tabId, this.of(tabId), { to: 'close' })
  }
  private closed(tabId: string, page: Page, event: LifeEvent, keep = true): Promise<void> {
    this.turn(tabId, page, event)
    page.playing = false
    clearTimeout(page.resting)
    return this.shut(tabId, keep)
  }
  private async lost(tabId: string, page: Page, said: Lost): Promise<void> {
    if (!('going' in page.life)) return
    let load = said
    if (load.at === 'failed') {
      const { upgrade } = page
      const now = upgrade ? settled(upgrade, load.url, load.why) : 'unrelated'
      if (now !== 'unrelated') page.upgrade = null
      if (upgrade && now === 'fallback') return this.go(tabId, upgrade.fallback)
      if (isWebAddress(load.url) && page.standing) page.url = load.url
      load = { ...load, url: page.url ?? load.url }
    }
    page.back = false
    page.forward = false
    page.shot = null
    if (page.live) await this.closed(tabId, page, { to: 'over', load })
    else this.turn(tabId, page, { to: 'over', load })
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
  private async whereIs(tabId: string): Promise<Gives<'web_look'> | null> {
    if (this.held.get(tabId)?.frozen) return null
    return Promise.race([
      this.ask(tabId, () => invoke('web_look', { tab: tabId })),
      new Promise<null>((go) => setTimeout(() => go(null), LOOK_WAITS)),
    ])
  }
  async stepAddress(tabId: string, by: -1 | 1): Promise<string | null> {
    const said = await this.whereIs(tabId)
    return said?.trail[said.at + by] ?? null
  }
  private wake(page: Page) {
    clearTimeout(page.resting)
    page.resting = undefined
    page.looked = sinceNow()
    page.edited = null
  }
  private async bound(): Promise<void> {
    ;(await sleeping()).bound(this)
  }
  private async ask<T>(tabId: string, sent: () => Promise<T>): Promise<T | null> {
    return isDesktop && this.held.get(tabId)?.live ? sent().catch(() => null) : null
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
    await this.ask(tabId, () => invoke('web_navigate', { tab: tabId, url }))
  }
  async step(tabId: string, step: Step, by = 1): Promise<void> {
    const page = this.held.get(tabId)
    const load = page?.load
    if (page && (step === 'reload' || step === 'fresh')) {
      if (page.life.at === 'over') {
        page.become({ to: 'again' })
        return
      }
      if (load?.at === 'slow' && !(await this.whereIs(tabId)) && page.live) {
        if (isWebAddress(load.url)) page.url = load.url
        await this.reopen(tabId, page, () => true)
        return
      }
    }
    if (page?.live) page.upgrade = null
    await this.ask(tabId, () => invoke('web_step', { tab: tabId, step, by }))
  }
  async trail(tabId: string): Promise<{ urls: string[]; at: number }> {
    const [urls, at] = (await this.ask(tabId, () => invoke('web_trail', { tab: tabId }))) ?? [[], 0]
    return { urls, at }
  }
  async zoom(tabId: string, factor: number): Promise<void> {
    await this.ask(tabId, () => invoke('web_zoom', { tab: tabId, factor }))
  }
  async print(tabId: string): Promise<void> {
    await this.ask(tabId, () => invoke('web_print', { tab: tabId }))
  }
  read(tabId: string, selection: boolean): Promise<Gives<'web_clip'> | null> {
    return this.ask(tabId, () => invoke('web_clip', { tab: tabId, selection }))
  }
  private async saw(tabId: string, url: string, title: string): Promise<void> {
    if (this.held.get(tabId)?.inPrivate) return
    ;(await history()).saw(tabId, url, title)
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
    void history().then((visited) => visited.left(tabId))
    this.asked.delete(tabId)
    if (page.inPrivate) void import('./sites').then(({ forgetAside }) => forgetAside(tabId))
    if (!isDesktop || !page.live) this.drop(tabId)
    else {
      void this.look(tabId).then(() => {
        if (this.gone.has(tabId)) this.act(tabId, page, { to: 'forget' })
      })
    }
  }
  protected drop(tabId: string): void {
    this.held.get(tabId)?.late?.()
    this.held.delete(tabId)
    if (!this.each().some(([, page]) => page.inPrivate)) {
      void import('./permissions.svelte').then(({ grants }) => grants.leftPrivate())
    }
    if (isDesktop) void this.shut(tabId, false)
  }
  keepOnly(ids: readonly string[]) {
    const kept = new Set(ids)
    for (const tabId of [...this.held.keys()]) if (!kept.has(tabId)) this.forget(tabId)
  }
  private readonly asked = new Map<string, string>()
  asksIn = $state.raw<(tab: string) => boolean>(() => false)
  openBlocked(tabId: string): void {
    const page = this.held.get(tabId)
    const url = page?.blocked
    if (!page || !url) return
    page.blocked = null
    void this.openAsked({ tab: tabId, url, behind: false })
  }
  private async openAsked(said: Opening): Promise<void> {
    const { workspace } = await import('../../workspace/src/api')
    const opened = workspace.openPage(said.url, said.behind ? 'behind' : 'front', said.tab)
    if (opened !== null) this.asked.set(opened, said.tab)
  }
  private async closedItself(tabId: string): Promise<void> {
    const page = this.held.get(tabId)
    await page?.opening
    if (!page?.live || this.held.get(tabId) !== page) return
    const { closeItself } = await import('./self-close')
    await closeItself(tabId, this.asked.get(tabId))
  }
  private async downloaded(tabId: string): Promise<void> {
    const page = this.held.get(tabId)
    const opener = this.asked.get(tabId)
    if (opener === undefined || !page || page.titled) return
    const { closeItself } = await import('./self-close')
    await closeItself(tabId, opener)
  }
  private async listen(): Promise<void> {
    if (!isDesktop || typeof window === 'undefined') return
    const [windows, stills, asks, pointed, loads, news, { workspace }] = await listeners()
    this.listening ??= (async () => {
      unawaited(dropped().then((one) => one.sweep()))
      const { hearHere } = windows
      const hear = <K extends PageWire>(wire: K, take: (page: Page, said: Wires[K]) => void) =>
        hearHere(wire, (said) => {
          const page = this.held.get(said.tab)
          if (page) take(page, said)
        })
      await hear('orden://web-open', (_, said) => {
        if (opens(said)) void this.openAsked(said)
      })
      await hearPresses((said, later) => chooseTab(workspace, said, later))
      await hear('orden://web-blocked', (page, said) => {
        if (opens(said)) page.blocked = said.url
      })
      await hear('orden://web-drew', (page, { tab, picture }) => {
        if (page.place.light === 'waking') this.act(tab, page, { to: 'drew' })
        else void stills.drew(this, tab, picture)
      })
      stills.watchGround()
      await asks.hearAsks(hearHere)
      pointed.watchOver()
      await hearHere('orden://web-pointer', (said) => {
        pointed.pointerMoved(said, (tab) => {
          const page = this.held.get(tab)
          if (page) page.stirred = true
          return page?.shown ? page.pane : null
        })
      })
      await hearHere('orden://web-key', (said) => {
        for (const [, page] of this.held) if (page.shown) page.stirred = true
        replay(said)
      })
      const { downloads } = loads
      await hearHere('orden://web-download', (said) => {
        if (downloads.heard(said, this.held.has(said.tab))) void this.downloaded(said.tab)
      })
      unawaited(downloads.load())
      await hear('orden://web-icon', (page, { icon }) => {
        page.marked(icon)
        if (!icon) return
        const { path, title } = page
        const at = page.at ?? page.url
        if (!page.inPrivate) {
          void import('./favicons').then((one) => one.saw(at, icon))
          void import('../../icons/src/api')
            .then((one) => one.siteIconSet())
            .then((one) => one.siteIcons.saw(at, title, icon))
        }
        if (path) {
          void Promise.all([import('./favicons'), import('../../marks/src/api')]).then(([one, files]) =>
            one.saw(files.addressOf(path), icon),
          )
        }
      })
      await news.listening(
        hearHere,
        (tab) => this.held.get(tab),
        (tab) => void this.closedItself(tab),
      )
      await hear('orden://web-tab', (page, { tab, url, title, back, forward, load }) => {
        if (load.at === 'failed' || load.at === 'crashed') return void this.lost(tab, page, load)
        page.stirred = true
        const was = page.loading
        const moved = url !== '' && url !== page.at
        page.become({ to: 'load', load })
        const on = page.loading
        if (moved || (on && !was)) {
          page.unplayable = false
          page.blocked = null
        }
        if (on !== was) page.loaded(on)
        page.back = back
        page.forward = forward
        if (title) {
          page.title = title
          page.titled = true
        }
        if (url) {
          page.at = url
          if (page.standing) {
            if (page.typing === 'no') page.url = url
            else if (url !== page.url) page.typing = 'moved'
          }
          void this.saw(tab, url, title)
        }
        const ended = was && !on
        const drawn = load.at === 'shown' || (load.at !== 'waiting' && load.over)
        if (drawn && page.place.light === 'opening') this.act(tab, page, { to: 'drew' })
        if (!drawn && load.at !== 'waiting') this.act(tab, page, { to: 'bare' })
        if (ended) {
          page.landed ??= page.url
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
  if (isDesktop) void import('./carry-in').then(step)
}
providePort('web.pages', {
  of: (tab) => pages.of(tab),
  tabs: () => pages.each().map(([tab]) => tab),
  addressOf: (tab) => pages.addressOf(tab),
  loadingOf: (tab) => pages.peek(tab)?.loading ?? false,
  lentOf: (tab) => pages.peek(tab)?.lent ?? false,
  asksIn: (tab) => pages.asksIn(tab),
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
  iconOf: (tab) => pages.peek(tab)?.icon ?? null,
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
        void import('./favicons').then((one) => one.later())
      }
      return picture
    }
    return null
  }
}
export const favicons = new Favicons()
export { siteMark } from '../../marks/src/api'
