import { app, BaseWindow, ipcMain, Menu, session, WebContentsView } from 'electron'
import type { DownloadItem, IpcMainEvent, Session, WebContents, WebPreferences } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Act, Ask, HostEvent, Key, Page, PageId, WindowId } from '../../ui/host.ts'
import { serve } from './serve.ts'
import type { Calls, Input, Place, Words } from './wire.ts'

export interface Shown {
  id: WindowId
  window: BaseWindow
  ui: WebContentsView
  first: boolean
  ready: boolean
  keys: Key[]
  focused: PageId | null
}

export interface Held {
  page: Page
  shown: Shown
  contents: WebContents | null
  going: { act: Act | null; url: string | null; leaving: boolean }
}

export interface Kind {
  name: string
  patches: string[]
  prefs: WebPreferences
  clear: boolean
  created(held: Held): void
  closed(held: Held): void
  token?(held: Held): string
  move(held: Held, to: Shown): Promise<boolean>
  opened(shown: Shown): void
  place(shown: Shown, places: Place[]): void
  input(held: Held, input: Input): void
}

const own = import.meta.dirname
const ui = join(own, 'ui')
const shown = new Map<WindowId, Shown>()
const pages = new Map<PageId, Held>()
const asks = new Map<string, (yes: boolean, value: string) => void>()
const readied = new WeakSet<Session>()
let port = 0
let count = 0
let made: Kind

export const pagePreload = join(own, 'page-preload.cjs')
export const heldOf = (contents: WebContents): Held | undefined => [...pages.values()].find((one) => one.contents === contents)
export const heldBy = (id: PageId): Held | undefined => pages.get(id)

export const guestPrefs = (profile: string): WebPreferences => ({
  partition: `persist:${profile.replace(/[^\w-]/g, '')}`,
  preload: pagePreload,
  sandbox: true,
  contextIsolation: true,
  nodeIntegration: false,
  nodeIntegrationInSubFrames: true,
  webviewTag: false,
})

function say(to: Shown, event: HostEvent): void {
  if (!to.ui.webContents.isDestroyed()) to.ui.webContents.send('event', event)
}

export function tell(held: Held, event: HostEvent): void {
  if (held.shown.ready) say(held.shown, event)
}

function ask(held: Held, what: Ask): Promise<{ yes: boolean; value: string }> {
  const id = `ask-${++count}`
  return new Promise((done) => {
    asks.set(id, (yes, value) => {
      asks.delete(id)
      done({ yes, value })
    })
    tell(held, { on: 'ask', id: held.page.id, ask: id, what })
  })
}

function matches(key: Key, input: Electron.Input): boolean {
  const mod = process.platform === 'darwin' ? input.meta : input.control
  return (
    key.key.toLowerCase() === input.key.toLowerCase() &&
    !!key.mod === mod &&
    !!key.shift === input.shift &&
    !!key.alt === input.alt
  )
}

function taken(to: Shown, event: Electron.Event, input: Electron.Input): void {
  const key = input.type === 'keyDown' ? to.keys.find((one) => matches(one, input)) : undefined
  if (!key) return
  event.preventDefault()
  say(to, { on: 'key', key })
}

function told(held: Held, item: DownloadItem): void {
  const key = `download-${++count}`
  item.setSavePath(freeIn(app.getPath('downloads'), basename(item.getFilename()) || 'download'))
  const send = (state: 'going' | 'done' | 'failed') =>
    tell(held, {
      on: 'download',
      id: held.page.id,
      download: { key, name: basename(item.getSavePath()), received: item.getReceivedBytes(), total: item.getTotalBytes(), state },
    })
  send('going')
  item.on('updated', () => send('going'))
  item.once('done', (_event, state) => send(state === 'completed' ? 'done' : 'failed'))
}

function freeIn(folder: string, name: string): string {
  const [, stem = name, end = ''] = /^(.+?)(\.[^.]+)?$/.exec(name) ?? []
  for (let n = 0; ; n++) {
    const path = join(folder, n ? `${stem} (${n})${end}` : name)
    if (!existsSync(path)) return path
  }
}

const granted = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write', 'keyboardLock', 'persistent-storage', 'background-sync', 'screen-wake-lock', 'sensors'])

function ready(one: Session): void {
  if (readied.has(one)) return
  readied.add(one)
  one.setUserAgent(one.getUserAgent().replace(/ (Electron|web-lab[\w-]*)\/\S+/gi, ''))
  const allowed = new Set<string>()
  one.setPermissionRequestHandler((contents, permission, decide, details) => {
    const held = heldOf(contents)
    if (granted.has(permission)) return decide(true)
    if (!held) return decide(false)
    const origin = new URL(details.requestingUrl).origin
    const media = 'mediaTypes' in details ? (details.mediaTypes ?? []).join(' ') : ''
    const wants = media ? `${permission} ${media}` : permission
    void ask(held, { kind: 'permission', origin, wants }).then(({ yes }) => {
      if (yes) allowed.add(`${origin} ${permission}`)
      decide(yes)
    })
  })
  one.setPermissionCheckHandler((_contents, permission, origin) => granted.has(permission) || allowed.has(`${origin.replace(/\/$/, '')} ${permission}`))
  one.on('will-download', (event, item, contents) => {
    const held = heldOf(contents)
    if (held) told(held, item)
    else event.preventDefault()
  })
}

export function hold(held: Held, contents: WebContents): void {
  const { page, going } = held
  held.contents = contents
  ready(contents.session)
  contents.once('destroyed', () => {
    if (held.contents === contents) held.contents = null
  })
  const at = () =>
    tell(held, {
      on: 'url',
      id: page.id,
      url: (page.url = contents.getURL() || page.url),
      back: contents.navigationHistory.canGoBack(),
      forward: contents.navigationHistory.canGoForward(),
    })
  contents.on('page-title-updated', (_event, title) => tell(held, { on: 'title', id: page.id, title: (page.title = title) }))
  contents.on('page-favicon-updated', (_event, [icon]) => {
    if (icon) tell(held, { on: 'icon', id: page.id, icon: (page.icon = icon) })
  })
  contents.on('did-navigate', at)
  contents.on('did-navigate-in-page', at)
  contents.on('did-start-loading', () => tell(held, { on: 'loading', id: page.id, loading: true }))
  contents.on('did-stop-loading', () => tell(held, { on: 'loading', id: page.id, loading: false }))
  contents.on('did-fail-load', (_event, code, reason, _url, main) => {
    if (main && code !== -3) tell(held, { on: 'failed', id: page.id, reason })
  })
  contents.on('render-process-gone', (_event, { reason }) => {
    if (reason !== 'clean-exit') tell(held, { on: 'failed', id: page.id, reason })
  })
  contents.on('focus', () => tell(held, { on: 'focus', id: page.id }))
  contents.on('before-input-event', (event, input) => taken(held.shown, event, input))
  contents.setWindowOpenHandler(({ url }) => {
    tell(held, { on: 'open', id: page.id, url })
    return { action: 'deny' }
  })
  contents.on('context-menu', (_event, said) =>
    tell(held, {
      on: 'menu',
      id: page.id,
      menu: {
        x: said.x,
        y: said.y,
        link: said.linkURL || undefined,
        image: said.mediaType === 'image' ? said.srcURL : undefined,
        selection: said.selectionText || undefined,
        editable: said.isEditable || undefined,
      },
    }),
  )
  contents.on('found-in-page', (_event, found) =>
    tell(held, { on: 'found', id: page.id, at: found.activeMatchOrdinal, of: found.matches }),
  )
  contents.on('enter-html-full-screen', () => tell(held, { on: 'full', id: page.id, full: true }))
  contents.on('leave-html-full-screen', () => tell(held, { on: 'full', id: page.id, full: false }))
  contents.on('will-navigate', ({ url }) => {
    going.url = url
  })
  contents.on('will-prevent-unload', (event) => {
    if (going.leaving) {
      going.leaving = false
      event.preventDefault()
      return
    }
    void ask(held, { kind: 'leave', text: '' }).then(({ yes }) => {
      if (!yes) return
      going.leaving = true
      if (going.url) void contents.loadURL(going.url).catch(() => {})
      else if (going.act) act(held, going.act)
    })
  })
}

const swallow = () => {}

function act(held: Held, said: Act): void {
  const { contents, going } = held
  if (!contents) return
  going.act = said
  going.url = null
  switch (said.do) {
    case 'back':
      return contents.navigationHistory.goBack()
    case 'forward':
      return contents.navigationHistory.goForward()
    case 'reload':
      return contents.reload()
    case 'stop':
      return contents.stop()
    case 'focus':
      return contents.focus()
    case 'cut':
      return contents.cut()
    case 'copy':
      return contents.copy()
    case 'paste':
      return contents.paste()
    case 'selectAll':
      return contents.selectAll()
    case 'inspect':
      return contents.openDevTools({ mode: 'detach' })
    case 'go':
      return void contents.loadURL(said.url).catch(swallow)
    case 'save':
      return contents.downloadURL(said.url)
    case 'find':
      return void (said.text ? contents.findInPage(said.text, { forward: !said.back }) : contents.stopFindInPage('clearSelection'))
    case 'findEnd':
      return contents.stopFindInPage('keepSelection')
    case 'zoom':
      return contents.setZoomFactor(said.factor)
  }
}

function pss(pid: number): number {
  try {
    return Number(/^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'))?.[1] ?? 0)
  } catch {
    return 0
  }
}

function stats(): { processes: number; memory: number } {
  const all = app.getAppMetrics()
  const kilobytes = all.reduce(
    (sum, one) => sum + (process.platform === 'linux' ? pss(one.pid) : (one.memory.privateBytes ?? one.memory.workingSetSize)),
    0,
  )
  return { processes: all.length, memory: kilobytes * 1024 }
}

export function open(near?: Shown): Shown {
  const [x = 80, y = 60] = near?.window.getPosition() ?? []
  const window = new BaseWindow({ width: 1280, height: 820, ...(near ? { x: x + 60, y: y + 60 } : {}), title: made.name, backgroundColor: '#17181c' })
  const view = new WebContentsView({ webPreferences: { ...made.prefs, preload: join(own, 'preload.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: false } })
  if (made.clear) view.setBackgroundColor('#00000000')
  const one: Shown = { id: `window-${window.id}`, window, ui: view, first: shown.size === 0 && count === 0, ready: false, keys: [], focused: null }
  count++
  shown.set(one.id, one)
  window.contentView.addChildView(view)
  const fit = () => {
    const { width, height } = window.getContentBounds()
    view.setBounds({ x: 0, y: 0, width, height })
  }
  fit()
  window.on('resize', fit)
  window.on('enter-full-screen', fit)
  window.on('leave-full-screen', fit)
  view.webContents.on('before-input-event', (event, input) => {
    if (one.focused) taken(one, event, input)
  })
  view.webContents.on('will-navigate', (event) => event.preventDefault())
  view.webContents.on('page-title-updated', (_event, title) => window.setTitle(title))
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  const contents = view.webContents
  contents.on('destroyed', () => {
    if (!window.isDestroyed()) window.close()
  })
  window.on('closed', () => {
    for (const held of [...pages.values()]) if (held.shown === one) drop(held)
    shown.delete(one.id)
    if (!contents.isDestroyed()) contents.close()
  })
  made.opened(one)
  void view.webContents.loadURL(`http://localhost:${port}/index.html`)
  return one
}

function drop(held: Held): void {
  pages.delete(held.page.id)
  made.closed(held)
}

async function toWindow(held: Held, window: WindowId | null): Promise<boolean> {
  const from = held.shown
  const to = window ? shown.get(window) : open(from)
  if (!to || to === from) return false
  if (!(await made.move(held, to))) {
    if (!window) to.window.close()
    return false
  }
  held.shown = to
  say(from, { on: 'depart', id: held.page.id })
  if (to.ready) say(to, { on: 'arrive', page: held.page })
  to.window.focus()
  return true
}

export function run(kind: Kind): void {
  made = kind
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
  const calls: { [K in keyof Calls]: (from: Shown, ...said: Parameters<Calls[K]>) => ReturnType<Calls[K]> | Promise<ReturnType<Calls[K]>> } = {
    start: (from) => {
      from.ready = true
      return {
        info: {
          name: kind.name,
          engine: `Electron ${process.versions.electron}, Chromium ${process.versions.chrome}`,
          patches: kind.patches,
          samples: `http://127.0.0.1:${port}/samples/`,
          check: process.env.LAB_CHECK ?? null,
          window: from.id,
          first: from.first,
        },
        pages: [...pages.values()].filter((one) => one.shown === from).map((one) => one.page),
      }
    },
    toWindow: (_from, id, window) => {
      const held = pages.get(id)
      return held ? toWindow(held, window) : false
    },
    token: (_from, id) => {
      const held = pages.get(id)
      return (held && kind.token?.(held)) ?? ''
    },
    windows: () => [...shown.values()].map((one) => ({ id: one.id, title: one.window.getTitle() })),
    stats: () => stats(),
  }
  const words: { [K in keyof Words]: (from: Shown, ...said: Parameters<Words[K]>) => void } = {
    create: (from, id, url, profile) => {
      const held: Held = { page: { id, url, profile }, shown: from, contents: null, going: { act: null, url: null, leaving: false } }
      pages.set(id, held)
      kind.created(held)
    },
    close: (_from, id) => {
      const held = pages.get(id)
      if (held) drop(held)
    },
    act: (_from, id, said) => {
      const held = pages.get(id)
      if (held) act(held, said)
    },
    answer: (_from, id, yes, value) => asks.get(id)?.(yes, value ?? ''),
    claim: (from, keys) => void (from.keys = keys),
    newWindow: (from) => void open(from),
    fullWindow: (from, full) => from.window.setFullScreen(full),
    focused: (from, id) => {
      from.focused = id
      if (!id) from.ui.webContents.focus()
    },
    place: (from, places) => kind.place(from, places),
    input: (_from, id, said) => {
      const held = pages.get(id)
      if (held) kind.input(held, said)
    },
    ground: (from, colour) => from.window.setBackgroundColor(colour),
  }
  const by = (contents: WebContents) => [...shown.values()].find((one) => one.ui.webContents === contents)
  ipcMain.handle('call', (event, name: keyof Calls, ...said: unknown[]) => {
    const from = by(event.sender)
    if (!from || !Object.hasOwn(calls, name)) throw new Error('refused')
    return (calls[name] as (from: Shown, ...said: unknown[]) => unknown)(from, ...said)
  })
  ipcMain.on('tell', (event, name: keyof Words, ...said: unknown[]) => {
    const from = by(event.sender)
    if (from && Object.hasOwn(words, name)) (words[name] as (from: Shown, ...said: unknown[]) => void)(from, ...said)
  })
  ipcMain.on('ask', (event: IpcMainEvent, asked: 'alert' | 'confirm' | 'prompt', text: string, value: string) => {
    const held = heldOf(event.sender)
    if (!held) {
      event.returnValue = { yes: false, value: '' }
      return
    }
    void ask(held, asked === 'prompt' ? { kind: 'prompt', text, value } : { kind: asked, text }).then((said) => {
      event.returnValue = said
    })
  })
  app.on('window-all-closed', () => app.quit())
  void app.whenReady().then(async () => {
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null)
    port = await serve(ui)
    ready(session.defaultSession)
    open()
  })
}
