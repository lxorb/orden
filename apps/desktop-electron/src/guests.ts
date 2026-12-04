import { app, ipcMain, session as sessions, webContents } from 'electron'
import type { IpcMainInvokeEvent, Session, WebContents, WebPreferences } from 'electron'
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
function housed(guest: WebContents): void {
  housedSession(guest.session)
  guest.setWindowOpenHandler(() => ({ action: 'deny' }))
}
function housedSession(session: Session): void {
  if (housedSessions.has(session)) return
  housedSessions.add(session)
  guard(session)
  session.setUserAgent(plainAgent(session.getUserAgent()))
}
function guestOf(event: IpcMainInvokeEvent, id: unknown): WebContents {
  const guest = typeof id === 'number' ? webContents.fromId(id) : undefined
  if (guest?.hostWebContents === event.sender) return guest
  throw new Error('not a page of this window')
}
interface Trail {
  contents: number
}
const asked: Record<string, (guest: WebContents, said: Trail) => unknown> = {
  trail: (guest) => {
    const history = guest.navigationHistory
    return [history.getAllEntries().map((one) => one.url), history.getActiveIndex()]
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
      housed(guest)
    })
  })
  ipcMain.handle('orden:web', (event, command: unknown, said: unknown) => {
    const doing = typeof command === 'string' ? asked[command] : undefined
    if (!doing || typeof said !== 'object' || said === null) throw new Error(`the shell does no ${String(command)}`)
    const trail = said as Trail
    return doing(guestOf(event, trail.contents), trail)
  })
}
