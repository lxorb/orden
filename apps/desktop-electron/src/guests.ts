import { app, ipcMain, session as sessions, webContents } from 'electron'
import type { IpcMainInvokeEvent, Session, WebContents, WebPreferences } from 'electron'
import { pressedOf, readKeys } from './page-keys'
import type { AppKey } from './page-keys'
import { guard, own } from './permissions'

const PARTITION = /^(persist:web(-[\w-]{1,80})?|web-private)$/
const STARTS = new Set(['http:', 'https:', 'about:'])
const NAMED = / (Electron|orden[\w.-]*)\/\S+/gi
const LOOSE: (keyof WebPreferences)[] = [
  'preload',
  'nodeIntegration',
  'nodeIntegrationInSubFrames',
  'nodeIntegrationInWorker',
  'webviewTag',
  'allowRunningInsecureContent',
  'experimentalFeatures',
]
interface Asked {
  partition?: string
  src?: string
}
export function startsAt(src: string | undefined): boolean {
  if (!src) return true
  try {
    const url = new URL(src)
    return STARTS.has(url.protocol) && (url.protocol !== 'about:' || url.href === 'about:blank')
  } catch {
    return false
  }
}
export function lets(embedder: string, asked: Asked): boolean {
  return own(embedder) && PARTITION.test(asked.partition ?? '') && startsAt(asked.src)
}
export function locked(prefs: WebPreferences): WebPreferences {
  for (const one of LOOSE) Reflect.deleteProperty(prefs, one)
  Reflect.deleteProperty(prefs, 'preloadURL')
  return Object.assign(prefs, {
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    contextIsolation: true,
    sandbox: true,
    webSecurity: true,
    webviewTag: false,
  })
}
export const plainAgent = (agent: string): string => agent.replace(NAMED, '')
const housedSessions = new WeakSet<Session>()
const appKeys = new Map<number, AppKey[]>()
export const SAID = 'orden:said'
function housed(embedder: WebContents, guest: WebContents): void {
  housedSession(guest.session)
  guest.setWindowOpenHandler(() => ({ action: 'deny' }))
  heedKeys(embedder, guest)
}
const keyed = new WeakSet<WebContents>()
function pressedIn(embedder: WebContents, event: Electron.Event, input: Electron.Input): void {
  const pressed = pressedOf(appKeys.get(embedder.id) ?? [], input)
  if (!pressed) return
  event.preventDefault()
  embedder.send(SAID, 'orden://web-key', pressed)
}
function heedKeys(embedder: WebContents, guest: WebContents): void {
  guest.on('before-input-event', (event, input) => {
    pressedIn(embedder, event, input)
  })
  if (keyed.has(embedder)) return
  keyed.add(embedder)
  embedder.on('before-input-event', (event, input) => {
    if (webContents.getFocusedWebContents()?.hostWebContents?.id === embedder.id) pressedIn(embedder, event, input)
  })
}
function housedSession(session: Session): void {
  if (housedSessions.has(session)) return
  housedSessions.add(session)
  guard(session)
  session.setUserAgent(plainAgent(session.getUserAgent()))
}
function guestOf(event: IpcMainInvokeEvent, id: unknown): WebContents {
  const guest = typeof id === 'number' ? webContents.fromId(id) : undefined
  if (guest && guest.hostWebContents?.id === event.sender.id) return guest
  throw new Error('not a page of this window')
}
interface Said {
  contents?: number
  keys?: unknown
}
const ofGuest: Record<string, (guest: WebContents, said: Said) => unknown> = {
  trail: (guest) => {
    const history = guest.navigationHistory
    return [history.getAllEntries().map((one) => one.url), history.getActiveIndex()]
  },
}
const ofWindow: Record<string, (embedder: WebContents, said: Said) => unknown> = {
  keys: (embedder, said) => {
    appKeys.set(embedder.id, readKeys(said.keys))
  },
}
export function serve(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event, prefs, params) => {
      if (!lets(contents.getURL(), params)) {
        event.preventDefault()
        return
      }
      locked(prefs)
      if (params.partition) housedSession(sessions.fromPartition(params.partition))
    })
    contents.on('did-attach-webview', (_attached, guest) => {
      housed(contents, guest)
    })
  })
  ipcMain.handle('orden:web', (event, command: unknown, said: unknown) => {
    const name = typeof command === 'string' ? command : ''
    if (typeof said !== 'object' || said === null) throw new Error(`the shell was told nothing for ${name}`)
    const told = said as Said
    const forWindow = ofWindow[name]
    if (forWindow) {
      if (!own(event.sender.getURL())) throw new Error('only Orden itself hands its keys')
      return forWindow(event.sender, told)
    }
    const forGuest = ofGuest[name]
    if (!forGuest) throw new Error(`the shell does no ${name}`)
    return forGuest(guestOf(event, told.contents), told)
  })
}
