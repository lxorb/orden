import { app, ipcMain, session as sessions, shell, webContents } from 'electron'
import type { DownloadItem } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { cleanName, folderOf, freePath, Kept, partitionOf, said as told } from './downloads'
import type { Download } from './downloads'
import type { IpcMainInvokeEvent, Session, WebContents, WebFrameMain, WebPreferences } from 'electron'
import { pressedOf, readKeys } from './page-keys'
import type { AppKey } from './page-keys'
import { asksOf, dialogOf } from './page-asks'
import { own } from './permissions'
import { certificateOf, heard as certified } from './certificates'
import { fillOf, passOf, pointerOf, selectOf, swipeOf } from './page-parts'
import type { Told } from './page-parts'
import { copyStores, merge, storeOf, usedLast, webOrigins } from './web-state'

const SIGNED_LASTS = 5000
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
export function locked(prefs: WebPreferences, preload: string): WebPreferences {
  for (const one of LOOSE) Reflect.deleteProperty(prefs, one)
  Reflect.deleteProperty(prefs, 'preloadURL')
  return Object.assign(prefs, {
    preload,
    nodeIntegration: false,
    nodeIntegrationInSubFrames: true,
    contextIsolation: true,
    sandbox: true,
    webSecurity: true,
    webviewTag: false,
  })
}
export const plainAgent = (agent: string): string => agent.replace(NAMED, '')
const PRESSES = new Set(['mouseDown', 'rawKeyDown', 'keyDown', 'touchStart', 'gestureTapDown', 'pointerDown'])
const PRESS_LASTS = 5000
export interface Pressed {
  at: number
  spent: number
}
export function spends(pressed: Pressed, now: number): boolean {
  if (pressed.at < 0 || now - pressed.at >= PRESS_LASTS || pressed.spent === pressed.at) return false
  pressed.spent = pressed.at
  return true
}
interface Going {
  url: string
  type: string
  by: number
  at: number
}
const GOING_LASTS = 2000
const LEAVE_LASTS = 5000
const going = new Map<number, Going>()
const leaving = new Map<number, number>()
const embedders = new Map<number, WebContents>()
const ISOLATED = 1779
const READER = process.env.ORDEN_PAGE_READER ?? ''
const TINT = process.env.ORDEN_PAGE_TINT ?? ''
const LONGEST_PAGE = 4_000_000
const QUICK_QUALITY = 60
const SHARP_QUALITY = 92
async function shot(guest: WebContents, quick: boolean, sharp: boolean): Promise<string | null> {
  const image = await guest.capturePage()
  if (image.isEmpty()) return null
  if (!quick) return image.toDataURL()
  const { width } = image.getSize()
  const small = sharp ? image : image.resize({ width: Math.max(1, Math.round(width / 2)) })
  return `data:image/jpeg;base64,${small.toJPEG(sharp ? SHARP_QUALITY : QUICK_QUALITY).toString('base64')}`
}
const housedSessions = new WeakSet<Session>()
const appKeys = new Map<number, AppKey[]>()
const SAID = 'orden:said'
const TRACE = !!process.env.ORDEN_ELECTRON_TRACE
interface Waiting {
  embedder: WebContents
  answer: (allow: boolean, text?: string, said?: Said) => void
}
const waiting = new Map<number, Waiting>()
const granted = new WeakMap<Session, Set<string>>()
let asking = 0
function ask(embedder: WebContents, event: string, said: object, answer: Waiting['answer']): void {
  const id = ++asking
  waiting.set(id, { embedder, answer })
  if (TRACE) console.error(`asks: ${id} ${event}`)
  embedder.send(SAID, event, { ...said, id })
}
function originOf(url: string): string {
  try {
    return new URL(url).origin
  } catch {
    return ''
  }
}
function grantsOf(session: Session): Set<string> {
  let found = granted.get(session)
  if (!found) granted.set(session, (found = new Set()))
  return found
}
function housed(embedder: WebContents, guest: WebContents): void {
  housedSession(guest.session)
  const id = guest.id
  embedders.set(id, embedder)
  guest.once('destroyed', () => {
    embedders.delete(id)
    going.delete(id)
    leaving.delete(id)
  })
  const pressed: Pressed = { at: -1, spent: -1 }
  guest.on('input-event', (_event, input) => {
    if (PRESSES.has(input.type)) pressed.at = Date.now()
  })
  guest.on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown') pressed.at = Date.now()
  })
  guest.setWindowOpenHandler(({ url, disposition }) => {
    if (startsAt(url) && url !== 'about:blank')
      embedder.send(SAID, spends(pressed, Date.now()) ? 'orden://web-asks-open' : 'orden://web-asks-blocked', {
        contents: id,
        url,
        behind: disposition === 'background-tab',
      })
    return { action: 'deny' }
  })
  guest.on('will-prevent-unload', (event) => {
    const until = leaving.get(id) ?? 0
    leaving.delete(id)
    if (Date.now() < until) {
      event.preventDefault()
      return
    }
    const went = going.get(id)
    going.delete(id)
    const fresh = went && Date.now() - went.at < GOING_LASTS ? went : null
    const said = { kind: 'beforeunload', message: '', default: null, origin: originOf(guest.getURL()) || null }
    ask(
      embedder,
      'orden://web-asks-dialog',
      { contents: id, ...said, reload: fresh?.type === 'reload', going: fresh },
      (leave) => {
        if (leave) leaving.set(id, Date.now() + LEAVE_LASTS)
      },
    )
  })
  const signedLately = new Map<string, { said: [string, string] | null; at: number }>()
  const signing = new Map<string, ((user?: string, password?: string) => void)[]>()
  guest.on('login', (event, details, info, callback) => {
    event.preventDefault()
    const origin = originOf(details.url) || null
    const key = `${origin ?? ''} ${info.realm}`
    const lately = signedLately.get(key)
    signedLately.delete(key)
    if (lately && Date.now() - lately.at < SIGNED_LASTS) {
      if (lately.said) callback(...lately.said)
      else callback()
      return
    }
    const waiting = signing.get(key)
    if (waiting) {
      waiting.push(callback)
      return
    }
    signing.set(key, [callback])
    const said = { kind: 'sign-in', message: info.realm, default: null, origin }
    ask(embedder, 'orden://web-asks-dialog', { contents: id, ...said, reload: false }, (ok, text, answered) => {
      const user = typeof answered?.user === 'string' ? answered.user : ''
      signedLately.set(key, { said: ok ? [user, text ?? ''] : null, at: Date.now() })
      for (const one of signing.get(key) ?? []) {
        if (ok) one(user, text ?? '')
        else one()
      }
      signing.delete(key)
    })
  })
  heedKeys(embedder, guest)
  const dialogs: NodeJS.EventEmitter = guest
  dialogs.removeAllListeners(RUN_DIALOG)
  dialogs.on(RUN_DIALOG, (info: RunDialog, answer: (ok: boolean, text: string) => void) => {
    const said = dialogOf({ url: info.frame?.url ?? '', message: info.messageText, type: info.dialogType })
    if (!said) {
      answer(false, '')
      return
    }
    ask(embedder, 'orden://web-asks-dialog', { contents: guest.id, ...said, reload: false }, (ok, text) => {
      answer(ok, text ?? '')
    })
  })
}
const keyed = new WeakSet<WebContents>()
const focusedPages = new Map<number, number>()
function pressedIn(embedder: WebContents, event: Electron.Event, input: Electron.Input): void {
  const pressed = pressedOf(appKeys.get(embedder.id) ?? [], input)
  if (TRACE && input.type === 'keyDown')
    console.error(`keys: ${input.key} ${input.code} in a page: ${pressed ? 'the app' : 'the page'}`)
  if (!pressed) return
  event.preventDefault()
  embedder.send(SAID, 'orden://web-key', pressed)
}
function heedKeys(embedder: WebContents, guest: WebContents): void {
  guest.on('before-input-event', (event, input) => {
    if (focusedPages.get(embedder.id) === guest.id) pressedIn(embedder, event, input)
  })
  if (keyed.has(embedder)) return
  keyed.add(embedder)
  const id = embedder.id
  embedder.once('destroyed', () => focusedPages.delete(id))
  embedder.on('before-input-event', (event, input) => {
    if (focusedPages.has(id)) pressedIn(embedder, event, input)
  })
}
let kept: Kept | null = null
const items = new Map<number, DownloadItem>()
function downloads(): Kept {
  kept ??= new Kept(join(app.getPath('userData'), 'downloads.json'))
  return kept
}
function saving(item: DownloadItem, embedder: WebContents | null, contents: number): void {
  const folder = folderOf(process.env, app.getPath('downloads'))
  mkdirSync(folder, { recursive: true })
  const path = freePath(folder, cleanName(item.getFilename()))
  item.setSavePath(path)
  const total = item.getTotalBytes()
  const one = downloads().start('', item.getURL(), path, total > 0 ? total : null)
  items.set(one.id, item)
  const tell = (): void => {
    if (embedder && !embedder.isDestroyed())
      embedder.send(SAID, 'orden://web-asks-download', { contents, ...told(one) })
  }
  tell()
  item.on('updated', () => {
    one.received = item.getReceivedBytes()
    tell()
  })
  item.once('done', (_event, state) => {
    items.delete(one.id)
    one.received = item.getReceivedBytes()
    downloads().settle(one, state === 'completed' ? 'done' : state === 'cancelled' ? 'cancelled' : 'failed')
    tell()
  })
}
function downloadOf(said: Said): Download {
  const one = typeof said.id === 'number' ? downloads().find(said.id) : undefined
  if (!one) throw new Error('no such download')
  return one
}
const RUN_DIALOG = '-run-dialog'
interface RunDialog {
  frame?: { url: string }
  dialogType: string
  messageText: string
}
export interface Agents {
  owns: (contents: WebContents) => boolean
  refused: (contents: WebContents, text: string) => void
  download: (item: DownloadItem, contents: WebContents) => void
}
let agents: Agents | null = null
export function forAgents(hooks: Agents): void {
  agents = hooks
}
export function housedSession(session: Session): void {
  if (housedSessions.has(session)) return
  housedSessions.add(session)
  const grants = grantsOf(session)
  session.setPermissionRequestHandler((contents, permission, decide, details) => {
    if (agents?.owns(contents)) {
      agents.refused(contents, `Orden refused ${originOf(details.requestingUrl) || 'the page'} a permission`)
      decide(false)
      return
    }
    const asks = asksOf(permission, 'mediaTypes' in details ? (details.mediaTypes ?? []) : [])
    const embedder = contents.hostWebContents
    if (asks === 'allow' || asks === 'deny' || !embedder) {
      decide(asks === 'allow')
      return
    }
    const origin = originOf(details.requestingUrl)
    const key = `${origin} ${asks.join(' ')}`
    if (grants.has(key)) {
      decide(true)
      return
    }
    ask(embedder, 'orden://web-asks-permission', { contents: contents.id, origin, asks }, (allow) => {
      if (allow) grants.add(key)
      decide(allow)
    })
  })
  session.setPermissionCheckHandler((contents, permission, origin, details) => {
    if (contents && agents?.owns(contents)) return false
    const asks = asksOf(permission, details.mediaType && details.mediaType !== 'unknown' ? [details.mediaType] : [])
    if (asks === 'allow' || asks === 'deny') return asks === 'allow'
    return grants.has(`${originOf(details.requestingUrl ?? origin)} ${asks.join(' ')}`)
  })
  session.on('will-download', (_event, item, contents) => {
    if (agents?.owns(contents)) agents.download(item, contents)
    else saving(item, contents.hostWebContents ?? null, contents.id)
  })
  session.setDevicePermissionHandler(() => false)
  session.setCertificateVerifyProc((request, callback) => {
    certified(request.hostname, request.verificationResult === 'net::OK', request.certificate)
    callback(-3)
  })
  session.setUserAgent(plainAgent(session.getUserAgent()))
}
function guestOf(event: IpcMainInvokeEvent, id: unknown): WebContents {
  const guest = typeof id === 'number' ? webContents.fromId(id) : undefined
  if (guest && guest.hostWebContents?.id === event.sender.id) return guest
  throw new Error('not a page of this window')
}
interface Said {
  stores?: unknown
  private?: unknown
  clearing?: { since?: unknown; site?: unknown; cache?: unknown }
  sites?: unknown
  contents?: number
  keys?: unknown
  id?: unknown
  allow?: unknown
  text?: unknown
  user?: unknown
  address?: unknown
  partition?: unknown
  from?: unknown
  into?: unknown
  origins?: unknown
  quick?: unknown
  sharp?: unknown
  selection?: unknown
  select?: unknown
  frame?: unknown
  index?: unknown
}
const ofGuest: Record<string, (guest: WebContents, said: Said) => unknown> = {
  trail: (guest) => {
    const history = guest.navigationHistory
    return [history.getAllEntries().map((one) => one.url), history.getActiveIndex()]
  },
  shot: (guest, said) => shot(guest, said.quick === true, said.sharp === true),
  clip: (guest, said) =>
    guest.executeJavaScriptInIsolatedWorld(ISOLATED, [
      {
        code: READER.replace('__SELECTION__', said.selection === true ? 'yes' : 'no').replace(
          '__LONGEST__',
          String(LONGEST_PAGE),
        ),
      },
    ]),
  tint: (guest) => guest.executeJavaScript(TINT),
  'pass-fill': (guest, said) => {
    const fill = fillOf(said as Record<string, unknown>)
    const frame = guest.mainFrame.framesInSubtree.find((one) => frameOf(one) === said.frame)
    if (!frame) return false
    return doing(frame, 'fill', { ...fill, doc: docs.get(frameOf(frame)) })
  },
  'select-pick': (guest, said) =>
    typeof said.id === 'number' && (said.index === null || typeof said.index === 'number')
      ? doing(guest.mainFrame, 'pick', { id: said.id, index: said.index })
      : false,
}
const ofWindow: Record<string, (embedder: WebContents, said: Said) => unknown> = {
  focus: (embedder, said) => {
    if (typeof said.contents === 'number') focusedPages.set(embedder.id, said.contents)
    else focusedPages.delete(embedder.id)
    if (TRACE) console.error(`keys: the page in focus is ${String(said.contents)}`)
  },
  keys: (embedder, said) => {
    appKeys.set(embedder.id, readKeys(said.keys))
    if (TRACE) console.error(`keys: the app takes ${appKeys.get(embedder.id)?.length ?? 0} keys from its pages`)
  },
  merge: (_embedder, said) => {
    const from = storeOf(said.from)
    if (!from) throw new Error('the shared store is merged into nothing')
    return merge(from, null, webOrigins(said.origins), usedLast(from))
  },
  copy: (_embedder, said) => {
    const [from, into] = copyStores(said.from, said.into)
    return merge(from, into, webOrigins(said.origins), true)
  },
  proceed: (_embedder, said) => {
    const host = secureHost(said.address)
    if (typeof said.partition !== 'string' || !PARTITION.test(said.partition) || !host) return false
    const session = sessions.fromPartition(said.partition)
    let hosts = proceeding.get(session)
    if (!hosts) proceeding.set(session, (hosts = new Set()))
    hosts.add(host)
    return true
  },
  certificate: (_embedder, said) => (typeof said.address === 'string' ? certificateOf(said.address) : null),
  downloads: () => downloads().list.map(told),
  'download-open': (_embedder, said) => shell.openPath(downloadOf(said).path),
  'download-saved': (_embedder, said) => downloadOf(said).path,
  'download-cancel': (_embedder, said) => {
    items.get(downloadOf(said).id)?.cancel()
  },
  clear: async (_embedder, said) => {
    const stores = Array.isArray(said.stores) ? (said.stores as unknown[]) : [null]
    const sites = Array.isArray(said.sites) ? said.sites.filter((one): one is string => typeof one === 'string') : []
    const since = typeof said.clearing?.since === 'number' ? said.clearing.since : 0
    const origins = since > 0 ? [...new Set(sites.flatMap((one) => originOf(one) || []))] : undefined
    if (origins?.length === 0) return
    const parts = said.private === true ? ['web-private'] : stores.map(partitionOf)
    for (const part of parts) {
      const session = sessions.fromPartition(part)
      if (said.clearing?.site === true) await session.clearData(origins ? { origins } : {})
      if (said.clearing?.cache === true) await session.clearCache()
    }
  },
  answer: (embedder, said) => {
    const id = typeof said.id === 'number' ? said.id : -1
    const one = waiting.get(id)
    if (TRACE) console.error(`asks: ${id} answered ${said.allow === true}${one ? '' : ', not waiting'}`)
    if (one?.embedder.id !== embedder.id) return false
    waiting.delete(id)
    one.answer(said.allow === true, typeof said.text === 'string' ? said.text : undefined, said)
    return true
  },
}
function prompted(event: Electron.IpcMainEvent, message: unknown, value: unknown): void {
  const guest = event.sender
  const embedder = embedders.get(guest.id)
  const said =
    embedder && !embedder.isDestroyed() && event.senderFrame === guest.mainFrame
      ? dialogOf({ url: guest.getURL(), message: String(message), type: 'prompt', defaultPrompt: String(value) })
      : null
  if (!embedder || !said) {
    event.returnValue = null
    return
  }
  ask(embedder, 'orden://web-asks-dialog', { contents: guest.id, ...said, reload: false }, (ok, text) => {
    if (!guest.isDestroyed()) event.returnValue = ok ? (text ?? '') : null
  })
}
function went(event: Electron.IpcMainEvent, url: unknown, type: unknown, by: unknown): void {
  if (!embedders.has(event.sender.id) || event.senderFrame !== event.sender.mainFrame) return
  going.set(event.sender.id, {
    url: typeof url === 'string' ? url : '',
    type: typeof type === 'string' ? type : 'push',
    by: typeof by === 'number' ? by : 0,
    at: Date.now(),
  })
}
const proceeding = new WeakMap<Session, Set<string>>()
function secureHost(address: unknown): string {
  try {
    const url = new URL(String(address))
    return url.protocol === 'https:' ? url.host : ''
  } catch {
    return ''
  }
}
const frameOf = (frame: WebFrameMain): string => `${frame.processId}-${frame.routingId}`
const docs = new Map<string, string>()
const DOING_WAITS = 5000
let doings = 0
const doingNow = new Map<number, { frame: string; then: (done: boolean) => void }>()
function doing(frame: WebFrameMain, what: string, asked: object): Promise<boolean> {
  const id = ++doings
  return new Promise((done) => {
    const timer = setTimeout(() => {
      doingNow.delete(id)
      done(false)
    }, DOING_WAITS)
    doingNow.set(id, {
      frame: frameOf(frame),
      then: (one) => {
        clearTimeout(timer)
        doingNow.delete(id)
        done(one)
      },
    })
    frame.send('orden:do', id, what, asked)
  })
}
interface Parts {
  pass: boolean
  select: boolean
}
const PARTS_WAIT = 10000
const parts = new Map<number, Promise<Parts>>()
function partsOf(guest: WebContents): Promise<Parts> {
  const known = parts.get(guest.id)
  if (known) return known
  const embedder = embedders.get(guest.id) ?? guest.hostWebContents
  const none = { pass: false, select: false }
  if (!embedder || embedder.isDestroyed()) return Promise.resolve(none)
  const id = guest.id
  const asked = new Promise<Parts>((done) => {
    const timer = setTimeout(() => {
      parts.delete(id)
      done(none)
    }, PARTS_WAIT)
    ask(embedder, 'orden://web-asks-parts', { contents: id }, (_allow, _text, said) => {
      clearTimeout(timer)
      done({ pass: said?.allow === true, select: said?.select === true })
    })
  })
  parts.set(id, asked)
  guest.once('destroyed', () => parts.delete(id))
  return asked
}
function toldOf(guest: WebContents, frame: WebFrameMain, part: unknown, words: unknown): Told | null {
  if (part === 'pass') {
    const place = { frame: frameOf(frame), origin: frame.origin, url: frame.url, top: frame === guest.mainFrame }
    const said = passOf(words, place)
    if (said?.doc) docs.set(place.frame, said.doc)
    return said
  }
  if (frame !== guest.mainFrame && part !== 'swipe') return null
  const said =
    part === 'swipe'
      ? swipeOf(words)
      : part === 'pointer'
        ? pointerOf(words)
        : part === 'select'
          ? selectOf(words, guest.getZoomFactor())
          : null
  return said ? { event: `orden://web-${String(part)}`, said } : null
}
function pageSaid(event: Electron.IpcMainEvent, part: unknown, words: unknown): void {
  const guest = event.sender
  const embedder = embedders.get(guest.id)
  const frame = event.senderFrame
  if (TRACE && part === 'pass') console.error(`told: ${guest.id} embedder=${!!embedder} frame=${frame ? `${frameOf(frame)} ${frame.url} ${frame.origin}` : 'NONE'}`)
  if (!embedder || embedder.isDestroyed() || !frame) return
  const said = toldOf(guest, frame, part, words)
  if (TRACE && part === 'pass') console.error(`told: ${guest.id} -> ${said ? said.event : 'NULL'}`)
  if (said) embedder.send(SAID, 'orden://web-told', { contents: guest.id, ...said })
}
export function serve(): void {
  ipcMain.on('orden:prompt', prompted)
  ipcMain.on('orden:going', went)
  ipcMain.on('orden:page', pageSaid)
  ipcMain.on('orden:note', (event, what: unknown) => {
    if (TRACE) console.error(`note: ${event.sender.id} ${event.senderFrame ? frameOf(event.senderFrame) : 'NOFRAME'} ${String(what)}`)
  })
  app.on('certificate-error', (event, contents, url, _error, _certificate, callback) => {
    const host = secureHost(url)
    if (!host || !contents.hostWebContents || proceeding.get(contents.session)?.has(host) !== true) return
    event.preventDefault()
    callback(true)
  })
  ipcMain.handle('orden:parts', (event) => (embedders.has(event.sender.id) ? partsOf(event.sender) : null))
  ipcMain.on('orden:done', (event, id: unknown, done: unknown) => {
    const one = typeof id === 'number' ? doingNow.get(id) : undefined
    if (one && event.senderFrame && frameOf(event.senderFrame) === one.frame) one.then(done === true)
  })
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event, prefs, params) => {
      if (!lets(contents.getURL(), params)) {
        event.preventDefault()
        return
      }
      locked(prefs, join(__dirname, 'page-preload.cjs'))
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
