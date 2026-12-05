import type { Event as Heard } from '@tauri-apps/api/event'
import { internal, isNumber, isRecord, isString } from '../../platform/src/api'
import { elsewhere } from '../../windows/src/api'
import { built, type Act, type Asked } from './element-menu'
import { appKeyOf, type AppKey } from './keys'
import { shortcuts } from '../../shortcuts/src/api'

export interface View extends HTMLElement {
  loadURL(url: string): Promise<void>
  getURL(): string
  getTitle(): string
  isLoading(): boolean
  canGoBack(): boolean
  canGoForward(): boolean
  goToOffset(offset: number): void
  reload(): void
  reloadIgnoringCache(): void
  stop(): void
  setZoomFactor(factor: number): void
  getWebContentsId(): number
  executeJavaScript(code: string): Promise<unknown>
  findInPage(text: string, options: { forward: boolean; findNext: boolean }): number
  stopFindInPage(action: 'clearSelection'): void
  print(): Promise<void>
  setAudioMuted(muted: boolean): void
  isAudioMuted(): boolean
  openDevTools(): void
  inspectElement(x: number, y: number): void
  undo(): void
  redo(): void
  cut(): void
  copy(): void
  paste(): void
  delete(): void
  selectAll(): void
  replaceMisspelling(word: string): void
  copyImageAt(x: number, y: number): void
  downloadURL(url: string): void
}
interface Shell {
  web(command: string, said: object): Promise<unknown>
  heard(then: (event: string, payload: unknown) => void): void
}
type Then = (said: Heard<unknown>) => void
type Args = Record<string, unknown>
interface Held {
  view: View
  menu: { id: number; acts: Map<number, Act>; at: { x: number; y: number } } | null
  playing: boolean
  ready: Promise<void>
  painted: boolean
  place: { x: number; y: number } | null
  placed: string
  pass: boolean
  doing: Doing | null
}
interface Doing {
  at: number
  reload: boolean
  again: () => unknown
}
const DOING_LASTS = 2000
const leaves = new Map<number, (() => unknown) | null>()
function did(one: Held, reload: boolean, again: () => unknown): unknown {
  one.doing = { at: Date.now(), reload, again }
  return again()
}
function goneAgain(view: View, going: unknown): (() => unknown) | null {
  if (!isRecord(going) || !isString(going.url)) return null
  const { url, type, by } = going
  if (type === 'reload') return () => view.reload()
  if (type === 'traverse' && isNumber(by) && by !== 0) return () => view.goToOffset(by)
  return url ? () => view.loadURL(url).catch(() => undefined) : null
}
const READY_WAITS = 1500
function within(asked: Promise<unknown>, patience: number): Promise<unknown> {
  return Promise.race([asked, new Promise((go) => setTimeout(go, patience))])
}
const ABORTED = new Set([0, -1, -3, -301, -302])
const FAILURES: [codes: (code: number) => boolean, failure: string][] = [
  [(code) => code === -106 || code === -21, 'offline'],
  [(code) => code === -105 || code === -137 || code === -6, 'unknown'],
  [(code) => code === -7 || code === -118, 'slow'],
  [(code) => (code <= -100 && code >= -102) || [-104, -109, -15, -324].includes(code), 'unreachable'],
  [(code) => [-107, -113, -501].includes(code) || (code <= -200 && code >= -299), 'certificate'],
  [(code) => [-10, -20, -22, -27].includes(code), 'blocked'],
]
export function failureOf(code: number): string | null {
  if (ABORTED.has(code)) return null
  return FAILURES.find(([codes]) => codes(code))?.[1] ?? 'other'
}
const PRIVATE = 'web-private'
export function partitionOf(profile: unknown): string {
  if (!isRecord(profile) || profile.private === true) return PRIVATE
  return isString(profile.store) && profile.store
    ? `persist:web-${profile.store.replace(/[^\w-]/g, '_').slice(0, 80)}`
    : 'persist:web'
}
const LONGEST_TINT = 48
const TINT_POINTS = 3
const DRAWING_EVERY = 200
const PAUSE =
  "document.querySelectorAll('audio, video').forEach(function (one) { if (!one.paused) { one.pause(); one.setAttribute('data-orden-paused', '') } })"
const PLAY =
  "document.querySelectorAll('[data-orden-paused]').forEach(function (one) { one.removeAttribute('data-orden-paused'); one.play().catch(function () {}) })"
let ground = ''
let pageUi: unknown[] = []
const watched = new Map<string, ReturnType<typeof setInterval>>()
const held = new Map<string, Held>()
const partitions = new Map<string, string>()
const holes = new Map<string, HTMLElement>()
const ears = new Map<string, Set<Then>>()
let layer: HTMLElement | null = null
let heard = 0
let menus = 0
function shell(): Shell {
  return (window as unknown as { ordenShell: Shell }).ordenShell
}
function say(event: string, payload: unknown): void {
  for (const then of ears.get(event) ?? []) then({ event, id: ++heard, payload })
}
const LAYER = 'position:fixed;inset:0;pointer-events:none;z-index:var(--z-base, 0)'
const HIDDEN = 'visibility:hidden'
function layered(): HTMLElement {
  if (layer?.isConnected) return layer
  layer = document.createElement('div')
  layer.dataset.webLayer = ''
  layer.style.cssText = LAYER
  document.body.append(layer)
  return layer
}
function readied(view: View): Promise<void> {
  return new Promise((ready) => view.addEventListener('dom-ready', () => ready(), { once: true }))
}
function placeOf(hole: Element | undefined): string {
  if (!hole?.isConnected) return HIDDEN
  const box = hole.getBoundingClientRect()
  if (box.width < 1 || box.height < 1) return HIDDEN
  const card = hole.closest('[data-pane]')
  const outer = card?.getBoundingClientRect() ?? box
  const cut = [
    Math.max(0, outer.top - box.top),
    Math.max(0, box.right - outer.right),
    Math.max(0, box.bottom - outer.bottom),
    Math.max(0, outer.left - box.left),
  ]
  const style = card ? getComputedStyle(card) : null
  const round = `0 0 ${style?.borderBottomRightRadius ?? '0'} ${style?.borderBottomLeftRadius ?? '0'}`
  return [
    `left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px`,
    `clip-path:inset(${cut.map((one) => `${one}px`).join(' ')} round ${round})`,
  ].join(';')
}
export function place(tab: string): void {
  const one = held.get(tab)
  if (!one) return
  const placed = placeOf(holes.get(tab))
  if (placed === one.placed) return
  one.placed = placed
  one.view.style.cssText = viewStyle(placed)
}
const VIEW = 'position:absolute;border:0;pointer-events:auto'
const viewStyle = (placed: string): string => `${VIEW};${ground ? `background:${ground};` : ''}${placed}`
function tintOf(said: unknown): { theme: string; top: string[]; pictured: boolean } {
  const short = (one: unknown): string => (isString(one) && one.length <= LONGEST_TINT ? one : '')
  if (!isRecord(said)) return { theme: '', top: [], pictured: false }
  return {
    theme: short(said.theme),
    top: Array.isArray(said.top) ? said.top.slice(0, TINT_POINTS).map(short) : [],
    pictured: said.pictured === true,
  }
}
function moved(tab: string, view: View): void {
  try {
    say('orden://web-tab', {
      tab,
      url: view.getURL(),
      title: view.getTitle(),
      back: view.canGoBack(),
      forward: view.canGoForward(),
      loading: view.isLoading(),
    })
  } catch {
    say('orden://web-tab', { tab, url: '', title: '', back: false, forward: false, loading: true })
  }
}
function heed(tab: string, one: Held): void {
  const { view } = one
  const tell = () => {
    if (held.get(tab) === one) moved(tab, view)
  }
  for (const name of ['did-start-loading', 'did-stop-loading', 'page-title-updated', 'did-navigate-in-page'])
    view.addEventListener(name, tell)
  view.addEventListener('did-navigate', (event) => {
    tell()
    say('orden://web-page', {
      tab,
      said: 'arrived',
      url: (event as Event & { url: string }).url,
      failure: null,
      bare: false,
    })
  })
  view.addEventListener('did-fail-load', (event) => {
    const { errorCode, errorDescription, validatedURL, isMainFrame } = event as Event & {
      errorCode: number
      errorDescription: string
      validatedURL: string
      isMainFrame: boolean
    }
    const failure = isMainFrame ? failureOf(errorCode) : null
    if (failure)
      say('orden://web-page', {
        tab,
        said: 'arrived',
        url: validatedURL,
        failure,
        bare: true,
        reason: errorDescription,
      })
  })
  view.addEventListener('did-finish-load', () => {
    if (one.painted) return
    one.painted = true
    say('orden://web-painted', { tab })
    const place = one.place
    if (place) void view.executeJavaScript(`scrollTo(${place.x}, ${place.y})`).catch(() => undefined)
  })
  view.addEventListener('found-in-page', (event) => {
    const { matches, activeMatchOrdinal } = (
      event as Event & { result: { matches?: number; activeMatchOrdinal?: number } }
    ).result
    say('orden://web-found', { tab, count: matches ?? 0, at: (activeMatchOrdinal ?? 0) - 1 })
  })
  const sound = (playing: boolean) => () => {
    one.playing = playing
    say('orden://web-page', { tab, said: 'sound', playing, muted: view.isAudioMuted() })
  }
  view.addEventListener('media-started-playing', sound(true))
  view.addEventListener('media-paused', sound(false))
  view.addEventListener('context-menu', (event) => {
    const asked = (event as Event & { params: Asked }).params
    const { items, acts } = built(asked, view.canGoBack(), view.canGoForward())
    const id = ++menus
    one.menu = { id, acts, at: { x: asked.x, y: asked.y } }
    say('orden://web-menu', {
      tab,
      id,
      x: asked.x,
      y: asked.y,
      zoom: 1,
      link: asked.linkURL,
      image: asked.mediaType === 'image' ? asked.srcURL : '',
      keys: false,
      items,
    })
  })
  view.addEventListener('focus', focusMoved)
  view.addEventListener('blur', focusMoved)
  view.addEventListener('page-favicon-updated', (event) => {
    const icon = (event as Event & { favicons?: string[] }).favicons?.find((one) => /^(https?|data):/.test(one))
    if (icon) say('orden://web-icon', { tab, icon })
  })
  view.addEventListener('focus', () => {
    if (held.get(tab) === one) say('orden://web-chosen', { tab })
  })
  view.addEventListener('render-process-gone', () => {
    say('orden://web-page', { tab, said: 'crashed' })
  })
}
function open(args: Args): undefined {
  const tab = String(args.tab)
  const url = isString(args.url) ? args.url : 'about:blank'
  close(tab)
  const view = document.createElement('webview') as View
  view.setAttribute('partition', partitionOf(args.profile))
  view.setAttribute('allowpopups', '')
  view.dataset.webTab = tab
  view.style.cssText = viewStyle(HIDDEN)
  const revived = isRecord(args.revived) && isRecord(args.revived.place) ? args.revived.place : null
  const one: Held = {
    view,
    painted: false,
    place: revived && isNumber(revived.x) && isNumber(revived.y) ? { x: revived.x, y: revived.y } : null,
    ready: readied(view),
    placed: HIDDEN,
    pass: isRecord(args.profile) && args.profile.pass === true,
    doing: null,
    menu: null,
    playing: false,
  }
  heed(tab, one)
  held.set(tab, one)
  view.setAttribute('src', url)
  layered().append(view)
  place(tab)
  return undefined
}
function watchDrawing(tab: string, on: boolean, sharp: boolean): void {
  clearInterval(watched.get(tab))
  watched.delete(tab)
  if (!on) return
  let last = ''
  let busy = false
  watched.set(
    tab,
    setInterval(() => {
      const one = held.get(tab)
      if (!one || busy) return
      busy = true
      void shell()
        .web('shot', { contents: one.view.getWebContentsId(), quick: true, sharp })
        .then((picture) => {
          if (!isString(picture) || picture === last || !watched.has(tab)) return
          last = picture
          say('orden://web-drew', { tab, picture })
        })
        .catch(() => undefined)
        .finally(() => {
          busy = false
        })
    }, DRAWING_EVERY),
  )
}
function close(tab: string): void {
  watchDrawing(tab, false, false)
  const one = held.get(tab)
  if (!one) return
  held.delete(tab)
  partitions.set(tab, one.view.getAttribute('partition') ?? '')
  const privately = one.view.getAttribute('partition') === PRIVATE
  if (privately && ![...held.values()].some((each) => each.view.getAttribute('partition') === PRIVATE))
    void shell().web('clear', { private: true, clearing: { since: 0, site: true, cache: true } })
  one.view.remove()
}
async function heldOf(args: Args): Promise<Held> {
  const one = held.get(String(args.tab))
  if (!one) throw new Error('that page is not open')
  await within(one.ready, READY_WAITS)
  return one
}
async function found(args: Args): Promise<View> {
  return (await heldOf(args)).view
}
async function trail(view: View): Promise<[string[], number]> {
  const said = await shell().web('trail', { contents: view.getWebContentsId() })
  if (Array.isArray(said) && Array.isArray(said[0]) && isNumber(said[1])) return [said[0].filter(isString), said[1]]
  return [[view.getURL()], 0]
}
async function look(view: View): Promise<object> {
  const [[urls, at], place] = await Promise.all([
    trail(view),
    view.executeJavaScript('[scrollX, scrollY]').catch(() => [0, 0]),
  ])
  const [x, y] = Array.isArray(place) ? place.map((one) => (isNumber(one) ? one : 0)) : [0, 0]
  return { url: view.getURL(), x, y, trail: urls, at, edited: false }
}
function step(one: Held, args: Args): void {
  const { view } = one
  const by = isNumber(args.by) ? args.by : 1
  if (args.step === 'back') did(one, false, () => view.goToOffset(-by))
  else if (args.step === 'forward') did(one, false, () => view.goToOffset(by))
  else if (args.step === 'reload') did(one, true, () => view.reload())
  else if (args.step === 'fresh') did(one, true, () => view.reloadIgnoringCache())
  else if (args.step === 'stop') view.stop()
}
function acted(one: Held, act: Act): void {
  const { view } = one
  const at = one.menu?.at ?? { x: 0, y: 0 }
  switch (act.act) {
    case 'step':
      if (act.to === 'reload') did(one, true, () => view.reload())
      else did(one, false, () => view.goToOffset(act.to === 'back' ? -1 : 1))
      return
    case 'edit':
      view[act.to]()
      return
    case 'write':
      void navigator.clipboard.writeText(act.text).catch(() => undefined)
      return
    case 'spell':
      view.replaceMisspelling(act.word)
      return
    case 'save':
      view.downloadURL(act.url)
      return
    case 'copyImage':
      view.copyImageAt(at.x, at.y)
      return
    case 'inspect':
      view.inspectElement(at.x, at.y)
      return
    case 'print':
      void view.print().catch(() => undefined)
  }
}
function picked(args: Args): void {
  const one = held.get(String(args.tab))
  const menu = one?.menu
  if (!one || !menu || menu.id !== args.id) return
  one.menu = null
  const act = isNumber(args.command) ? menu.acts.get(args.command) : undefined
  if (act) acted(one, act)
}
const TAB_KEYS = [
  'edit.find',
  'edit.find-next',
  'edit.find-next.alt',
  'edit.find-previous',
  'edit.find-previous.alt',
  'web.devtools',
  'web.devtools.alt',
  'web.mute',
]
function tabKeys(): AppKey[] {
  return TAB_KEYS.flatMap((id) => appKeyOf(shortcuts.keyFor(id), shortcuts.platform) ?? [])
}
const ANSWERS: Record<string, (args: Args) => unknown> = {
  web_open: open,
  web_place: () => undefined,
  web_close: (args) => {
    close(String(args.tab))
  },
  web_navigate: async (args) => {
    const one = await heldOf(args)
    const url = args.url
    if (isString(url)) await did(one, false, () => one.view.loadURL(url).catch(() => undefined))
  },
  web_step: async (args) => step(await heldOf(args), args),
  web_trail: async (args) => trail(await found(args)),
  web_look: async (args) => look(await found(args)),
  web_zoom: async (args) => {
    if (isNumber(args.factor) && args.factor > 0) (await found(args)).setZoomFactor(args.factor)
  },
  web_shot: async (args) => {
    if (!held.has(String(args.tab))) return null
    const contents = (await found(args)).getWebContentsId()
    return shell()
      .web('shot', { contents, quick: args.quick === true })
      .catch(() => null)
  },
  web_watch_drawing: (args) => {
    watchDrawing(String(args.tab), args.on === true, args.sharp === true)
  },
  web_page_ui: (args) => {
    pageUi = Array.isArray(args.kinds) ? args.kinds : []
  },
  web_pass_fill: async (args) =>
    shell().web('pass-fill', {
      contents: (await found(args)).getWebContentsId(),
      frame: args.frame,
      origin: args.origin,
      form: args.form,
      values: args.values,
      submit: args.submit === true,
    }),
  web_select_pick: async (args) =>
    shell().web('select-pick', {
      contents: (await found(args)).getWebContentsId(),
      id: args.id,
      index: isNumber(args.index) ? args.index : null,
    }),
  web_ground: (args) => {
    if (!isString(args.ground) || !/^#[\da-f]{3,8}$/i.test(args.ground)) return
    ground = args.ground
    for (const one of held.values()) one.view.style.cssText = viewStyle(one.placed)
  },
  web_clip: async (args) =>
    shell().web('clip', { contents: (await found(args)).getWebContentsId(), selection: args.selection === true }),
  web_tint: async (args) =>
    tintOf(
      await shell()
        .web('tint', { contents: (await found(args)).getWebContentsId() })
        .catch(() => null),
    ),
  web_unfill: async (args) => {
    await (
      await found(args)
    )
      .executeJavaScript('document.fullscreenElement ? document.exitFullscreen().then(() => true) : false')
      .catch(() => undefined)
  },
  web_pause: async (args) => {
    await (await found(args)).executeJavaScript(args.paused === true ? PAUSE : PLAY).catch(() => undefined)
    return true
  },
  web_certificate: (args) => shell().web('certificate', { address: args.address }),
  web_merge: (args) => shell().web('merge', { from: args.from, origins: args.origins }),
  web_copy: (args) => shell().web('copy', { from: args.from, into: args.into, origins: args.origins }),
  web_proceed: (args) =>
    shell().web('proceed', {
      address: args.address,
      partition: held.get(String(args.tab))?.view.getAttribute('partition') ?? partitions.get(String(args.tab)),
    }),
  web_keys_app: (args) =>
    shell().web('keys', { keys: [...(Array.isArray(args.keys) ? (args.keys as unknown[]) : []), ...tabKeys()] }),
  web_keys_take: () => false,
  web_find: async (args) => {
    if (!isString(args.term) || !args.term) return
    const look = args.look
    ;(await found(args)).findInPage(args.term, { forward: look !== 'previous', findNext: look !== 'fresh' })
  },
  web_find_stop: async (args) => {
    ;(await found(args)).stopFindInPage('clearSelection')
  },
  web_print: async (args) => (await found(args)).print(),
  web_mute: async (args) => {
    const view = await found(args)
    view.setAudioMuted(args.muted === true)
    const one = held.get(String(args.tab))
    say('orden://web-page', {
      tab: args.tab,
      said: 'sound',
      playing: one?.playing ?? false,
      muted: view.isAudioMuted(),
    })
  },
  web_devtools: async (args) => {
    ;(await found(args)).openDevTools()
  },
  web_menu_pick: picked,
  web_downloads: () => shell().web('downloads', {}),
  web_download_open: (args) => shell().web('download-open', { id: args.id }),
  web_download_saved: (args) => shell().web('download-saved', { id: args.id }),
  web_download_cancel: (args) => shell().web('download-cancel', { id: args.id }),
  web_clear: (args) => shell().web('clear', { stores: args.stores, clearing: args.clearing, sites: args.sites }),
  web_permission_answer: (args) => shell().web('answer', { id: args.id, allow: args.allow === true }),
  web_dialog_answer: async (args) => {
    const again = isNumber(args.id) ? leaves.get(args.id) : undefined
    if (isNumber(args.id)) leaves.delete(args.id)
    const said = await shell().web('answer', {
      id: args.id,
      allow: args.ok === true,
      text: isString(args.text) ? args.text : '',
      ...(isString(args.user) ? { user: args.user } : {}),
    })
    if (said === true && args.ok === true) void again?.()
    return said
  },
}
export async function answer(command: string, args: Args = {}): Promise<unknown> {
  const doing = ANSWERS[command]
  if (!doing) throw new Error(`the Electron build has no ${command} yet`)
  return await doing(args)
}
export function hear(event: string, then: Then): Promise<() => void> {
  let set = ears.get(event)
  if (!set) ears.set(event, (set = new Set()))
  set.add(then)
  return Promise.resolve(() => {
    set.delete(then)
  })
}
const watching = new Map<string, ResizeObserver>()
export function hold(tab: string, hole: HTMLElement): () => void {
  holes.set(tab, hole)
  watching.get(tab)?.disconnect()
  const watch = new ResizeObserver(() => {
    place(tab)
  })
  watch.observe(hole)
  watching.set(tab, watch)
  place(tab)
  return () => {
    if (holes.get(tab) !== hole) return
    holes.delete(tab)
    watch.disconnect()
    watching.delete(tab)
    place(tab)
  }
}
const ASKED: Record<string, string> = {
  'orden://web-asks-open': 'orden://web-open',
  'orden://web-asks-permission': 'orden://web-permission',
  'orden://web-asks-dialog': 'orden://web-dialog',
  'orden://web-asks-download': 'orden://web-download',
  'orden://web-asks-blocked': 'orden://web-blocked',
}
function leaving(tab: string, said: Args): Args {
  const one = held.get(tab)
  if (!one || said.kind !== 'beforeunload' || !isNumber(said.id)) return said
  const { going, ...rest } = said
  const doing = one.doing && Date.now() - one.doing.at < DOING_LASTS ? one.doing : null
  one.doing = null
  leaves.set(said.id, doing?.again ?? goneAgain(one.view, going))
  return doing ? { ...rest, reload: doing.reload } : rest
}
function tabOf(contents: unknown): string | null {
  for (const [tab, one] of held) {
    try {
      if (one.view.getWebContentsId() === contents) return tab
    } catch {
      continue
    }
  }
  return null
}
function partsTold(payload: Args): void {
  whenNamed(payload.contents, (tab) => {
    const one = tab === null ? undefined : held.get(tab)
    void shell().web('answer', {
      id: payload.id,
      allow: one?.pass === true,
      select: !!one && pageUi.includes('select'),
    })
  })
}
export function heardFromShell(event: string, payload: unknown): void {
  if (event === 'orden://web-told' || event === 'orden://web-asks-parts') {
    if (!isRecord(payload)) return
    if (event === 'orden://web-asks-parts') {
      partsTold(payload)
      return
    }
    const tab = tabOf(payload.contents)
    if (tab !== null && isString(payload.event) && isRecord(payload.said)) say(payload.event, { ...payload.said, tab })
    return
  }
  const named = ASKED[event]
  if (!named) {
    say(event, payload)
    return
  }
  if (!isRecord(payload)) return
  const { contents, ...rest } = payload
  whenNamed(contents, (tab) => {
    if (tab !== null) say(named, { ...leaving(tab, rest), tab })
    else if (named === 'orden://web-download') say(named, { ...rest, tab: '' })
    else if (isNumber(rest.id)) void shell().web('answer', { id: rest.id, allow: false })
  })
}
const NAMING_TRIES = 100
const NAMING_AGAIN = 50
function whenNamed(contents: unknown, then: (tab: string | null) => void, tried = 0): void {
  const tab = tabOf(contents)
  if (tab === null && tried < NAMING_TRIES && heldBy(contents)) {
    setTimeout(() => {
      whenNamed(contents, then, tried + 1)
    }, NAMING_AGAIN)
    return
  }
  then(tab)
}
function heldBy(contents: unknown): boolean {
  return isNumber(contents) && [...held.values()].some((one) => !nameable(one.view))
}
function nameable(view: View): boolean {
  try {
    view.getWebContentsId()
    return true
  } catch {
    return false
  }
}
let toldFocus: number | null = null
function focusTold(): void {
  const active = document.activeElement
  let contents: number | null
  try {
    contents = active?.localName === 'webview' ? (active as View).getWebContentsId() : null
  } catch {
    contents = null
  }
  if (contents === toldFocus) return
  toldFocus = contents
  void shell().web('focus', { contents })
}
const focusMoved = (): void => queueMicrotask(focusTold)
export function into(tab: string): boolean {
  const view = held.get(tab)?.view
  view?.focus()
  return view !== undefined
}
export function viewOf(tab: string): View | null {
  return held.get(tab)?.view ?? null
}
export function take(): void {
  internal.web = answer
  elsewhere.hear = hear
  shell().heard(heardFromShell)
  document.addEventListener('focusin', focusMoved)
  document.addEventListener('focusout', focusMoved)
}
