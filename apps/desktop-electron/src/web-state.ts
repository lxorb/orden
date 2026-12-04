import { BrowserWindow, session as sessions } from 'electron'
import type { Debugger } from 'electron'
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { partitionOf } from './downloads'

export interface Cookie {
  name: string
  value?: string
  domain: string
  path?: string
  expires?: number
  session?: boolean
  partitionKey?: unknown
  secure?: boolean
  [more: string]: unknown
}
export interface Merged {
  cookies: number
  kept: number
  origins: number
  left: number
}
const PATH = '/__orden_restore'
const PATIENCE = 60_000
const VISIT = 15_000
const DATABASE_MOST = 16 * 1024 * 1024
const KEPT_FOR = 400 * 24 * 60 * 60
const LONGEST_STORE = 160
const PREFIXES = ['note_', 'space_', 'site_']
const DUMP = process.env.ORDEN_PAGE_DUMP ?? ''
const RESTORE = process.env.ORDEN_PAGE_RESTORE ?? ''
export function storeOf(asked: unknown): string | null {
  if (asked === null || asked === undefined || asked === '') return null
  const fine =
    typeof asked === 'string' &&
    asked.length <= LONGEST_STORE &&
    PREFIXES.some((prefix) => asked.startsWith(prefix) && asked.length > prefix.length) &&
    /^[a-z0-9._-]+$/.test(asked) &&
    !asked.endsWith('_')
  if (!fine) throw new Error('that is not the name of a web data store')
  return asked
}
export function copyStores(from: unknown, into: unknown): [string, string] {
  const [source, target] = [storeOf(from), storeOf(into)]
  if (!source || !target) throw new Error("a copy is from one note's store into another's")
  if (!target.startsWith('note_') || source === target) throw new Error("a copy is into another note's own store")
  return [source, target]
}
export const webOrigins = (origins: unknown): string[] =>
  Array.isArray(origins)
    ? origins.filter((one): one is string => typeof one === 'string' && /^https?:\/\//.test(one))
    : []
const shared = (cookie: Cookie): string => {
  const key = cookie.partitionKey
  const part =
    typeof key === 'string'
      ? [key, false]
      : typeof key === 'object' && key !== null
        ? [
            (key as { topLevelSite?: unknown }).topLevelSite,
            (key as { hasCrossSiteAncestor?: unknown }).hasCrossSiteAncestor === true,
          ]
        : null
  return JSON.stringify([cookie.name, cookie.domain.toLowerCase(), cookie.path ?? '/', part])
}
const ends = (cookie: Cookie): number | null => (cookie.session === true ? null : (cookie.expires ?? null))
export function chosen(from: Cookie[], into: Cookie[], fromUsedLast: boolean, at: number): [Cookie[], number] {
  const theirs = new Map(into.map((one) => [shared(one), one]))
  let kept = 0
  const taken = from.filter((one) => {
    const end = ends(one)
    if (end !== null && end <= at) return false
    const there = theirs.get(shared(one))
    if (!there) return true
    const thereEnds = ends(there)
    const newer = end !== null && thereEnds !== null && end !== thereEnds ? end > thereEnds : fromUsedLast
    if (!newer) kept++
    return newer
  })
  return [taken, kept]
}
export function written(cookie: Cookie, now: number): Record<string, unknown> {
  const { name, value, domain, path, secure, httpOnly, sameSite, priority, partitionKey, sourceScheme, sourcePort } =
    cookie
  const where = domain.startsWith('.') ? { domain } : { url: `${secure ? 'https' : 'http'}://${domain}${path ?? '/'}` }
  const key =
    typeof partitionKey === 'string' ? { topLevelSite: partitionKey, hasCrossSiteAncestor: false } : partitionKey
  return Object.fromEntries(
    Object.entries({
      name,
      value: value ?? '',
      ...where,
      path: path ?? '/',
      secure: secure === true,
      httpOnly: httpOnly === true,
      expires: ends(cookie) ?? now + KEPT_FOR,
      sameSite,
      priority,
      partitionKey: key,
      sourceScheme,
      sourcePort,
    }).filter(([, one]) => one !== undefined),
  )
}
export function lastUsed(folder: string): number | null {
  let seen = 0
  const newest = (at: string, depth: number): number | null => {
    let best: number
    try {
      best = statSync(at).mtimeMs
    } catch {
      return null
    }
    if (depth === 0) return best
    let entries
    try {
      entries = readdirSync(at, { withFileTypes: true })
    } catch {
      return best
    }
    for (const entry of entries) {
      if (++seen > 20_000) break
      const path = join(at, entry.name)
      const here = entry.isDirectory() ? newest(path, depth - 1) : mtime(path)
      if (here !== null && here > best) best = here
    }
    return best
  }
  return newest(folder, 5)
}
function mtime(path: string): number | null {
  try {
    return statSync(path).mtimeMs
  } catch {
    return null
  }
}
interface Answer {
  frameTree?: { frame?: { id?: string } }
  executionContextId?: number
  exceptionDetails?: { exception?: { description?: string }; text?: string }
  result?: { value?: unknown }
  cookies?: Cookie[]
}
function within<Value>(work: Promise<Value>, patience: number, what: string): Promise<Value> {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    work,
    new Promise<never>((_done, failed) => {
      timer = setTimeout(() => {
        failed(new Error(what))
      }, patience)
    }),
  ]).finally(() => {
    clearTimeout(timer)
  })
}
class Hidden {
  private constructor(
    private readonly window: BrowserWindow,
    private readonly tools: Debugger,
  ) {}
  static async open(partition: string): Promise<Hidden> {
    const window = new BrowserWindow({
      show: false,
      width: 1,
      height: 1,
      webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false },
    })
    const tools = window.webContents.debugger
    tools.attach('1.3')
    tools.on('message', (_event, method: string, params: { requestId?: string }, session?: string) => {
      if (method !== 'Fetch.requestPaused' || session || !params.requestId) return
      void tools
        .sendCommand('Fetch.fulfillRequest', {
          requestId: params.requestId,
          responseCode: 200,
          responseHeaders: [{ name: 'Content-Type', value: 'text/html; charset=utf-8' }],
          body: '',
        })
        .catch(() => undefined)
    })
    const hidden = new Hidden(window, tools)
    await hidden.call('Fetch.enable', { patterns: [{ urlPattern: `*${PATH}`, requestStage: 'Request' }] })
    return hidden
  }
  call(method: string, params: object = {}): Promise<Answer> {
    return within(this.tools.sendCommand(method, params) as Promise<Answer>, PATIENCE, `${method} was not answered`)
  }
  async visit(origin: string): Promise<void> {
    await within(
      this.window.webContents.loadURL(`${origin}${PATH}`),
      VISIT,
      `${origin} could not be opened to restore into`,
    )
  }
  async run(source: string, call: string): Promise<string> {
    const tree = await this.call('Page.getFrameTree')
    const frameId = tree.frameTree?.frame?.id
    if (!frameId) throw new Error('the page has no frame to run in')
    const world = await this.call('Page.createIsolatedWorld', {
      frameId,
      worldName: 'orden-state',
      grantUniveralAccess: false,
    })
    const answered = await this.call('Runtime.evaluate', {
      expression: `${source}\n;${call}`,
      contextId: world.executionContextId,
      awaitPromise: true,
      returnByValue: true,
    })
    if (answered.exceptionDetails)
      throw new Error(
        answered.exceptionDetails.exception?.description ?? answered.exceptionDetails.text ?? 'the script failed',
      )
    const value: unknown = answered.result?.value
    if (typeof value !== 'string') throw new Error('the script answered nothing')
    return value
  }
  close(): void {
    if (!this.window.isDestroyed()) this.window.destroy()
  }
}
interface Listed {
  origin: string
  local?: [string, string][] | null
  databases: { name: string }[]
}
function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`the page answered nonsense: ${String(error)}`, { cause: error })
  }
}
const quoted = (text: string): string => JSON.stringify(text)
const LIST = `ordenDump('list', ${quoted('{"session":false}')})`
async function copied(old: Hidden, global: Hidden, origin: string, fresh: boolean): Promise<boolean> {
  await global.visit(origin)
  const there = parsed(await global.run(DUMP, LIST)) as Listed
  if (there.origin !== origin) throw new Error(`the page was on ${there.origin} rather than ${origin}`)
  const has = (there.local?.length ?? 0) > 0 || there.databases.length > 0
  if (!fresh && has) return false
  await old.visit(origin)
  const here = parsed(await old.run(DUMP, LIST)) as Listed
  const local = here.local ?? []
  if (local.length === 0 && here.databases.length === 0) return false
  const databases: string[] = []
  for (const listing of here.databases) {
    const args = JSON.stringify({ name: listing.name, most: DATABASE_MOST })
    const text = await old.run(DUMP, `ordenDump('database', ${quoted(args)})`)
    const dumped = parsed(text) as { skip?: string | null; db?: unknown }
    if (!dumped.skip && dumped.db !== undefined && dumped.db !== null) databases.push(JSON.stringify(dumped.db))
  }
  if (local.length) await global.run(RESTORE, `ordenRestore('local', ${quoted(JSON.stringify(local))})`)
  for (const database of databases) await global.run(RESTORE, `ordenRestore('database', ${quoted(database)})`)
  return true
}
export async function merge(
  from: string,
  into: string | null,
  origins: string[],
  fromUsedLast: boolean,
): Promise<Merged> {
  const old = await Hidden.open(partitionOf(from))
  let global: Hidden | null = null
  try {
    global = await Hidden.open(partitionOf(into))
    const now = Date.now() / 1000
    const theirs = (await old.call('Network.getAllCookies')).cookies ?? []
    const ours = (await global.call('Network.getAllCookies')).cookies ?? []
    const [taken, kept] = chosen(theirs, ours, fromUsedLast, now)
    if (taken.length) await global.call('Network.setCookies', { cookies: taken.map((one) => written(one, now)) })
    const merged = { cookies: taken.length, kept, origins: 0, left: 0 }
    for (const origin of origins) {
      const done = await copied(old, global, origin, into !== null).catch(() => false)
      if (done) merged.origins++
      else merged.left++
    }
    return merged
  } finally {
    old.close()
    global?.close()
  }
}
export function usedLast(from: string): boolean {
  const store = lastUsed(sessions.fromPartition(partitionOf(from)).storagePath ?? '')
  const global = lastUsed(sessions.fromPartition(partitionOf(null)).storagePath ?? '')
  return store === null || global === null || store >= global
}
