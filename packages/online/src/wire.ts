import { frame, unframe } from '@orden/sync-core'
import type { Activity, MachineState, SleepReason } from './types'
import { isLoopbackUrl, isWebUrl } from './urls'

export const MOST_SOCKETS = 25
export const MOST_SESSIONS = 8
export const INPUT_RATE = 100
export const MOST_INPUT = 64 * 1024
export const SCROLLBACK = 5000
const MOST_CELLS = 1000
export function inputChunks(data: string, most = MOST_INPUT): string[] {
  const chunks: string[] = []
  let from = 0
  let bytes = 0
  for (let at = 0; at < data.length;) {
    const code = data.codePointAt(at) ?? 0
    const size = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
    if (bytes + size > most && at > from) {
      chunks.push(data.slice(from, at))
      from = at
      bytes = 0
    }
    bytes += size
    at += code > 0xffff ? 2 : 1
  }
  if (from < data.length || chunks.length === 0) chunks.push(data.slice(from))
  return chunks
}
export const KEYS_WAIT = 3 * 60_000
const REPORT = /^(?:[IO]|<[\d;]*[Mm]|\d+;\d+R|[?>][\d;]*c)$/
export function isReport(data: string): boolean {
  const [before, ...reports] = data.split('\x1b[')
  return before === '' && reports.length > 0 && reports.every((one) => REPORT.test(one))
}
export type ImageKind = 'png' | 'jpeg' | 'gif' | 'webp'
const IMAGE_KINDS: readonly ImageKind[] = ['png', 'jpeg', 'gif', 'webp']
export const MOST_IMAGE = 16 * 1024 * 1024
export const IMAGE_PART = (MOST_INPUT / 4) * 3
export const isImageId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z0-9]{16,64}$/.test(value)
export const socketPath = (term: string): string => `/v2/online/${encodeURIComponent(term)}/socket`
export type Refusal =
  'gone' | 'role' | 'list' | 'allowance' | 'budget' | 'off' | 'flag' | 'sessions' | 'rate' | 'large' | 'owner'
export const REFUSALS: readonly Refusal[] = [
  'gone',
  'role',
  'list',
  'allowance',
  'budget',
  'off',
  'flag',
  'sessions',
  'rate',
  'large',
  'owner',
]
export type DownReason = SleepReason | 'flag' | 'stopped' | 'restart'
const DOWN_REASONS: readonly DownReason[] = ['idle', 'allowance', 'budget', 'off', 'flag', 'stopped', 'restart']
const MACHINE_STATES: readonly MachineState[] = ['asleep', 'starting', 'awake', 'stopping']
export interface Restored {
  at: number
  program: string | null
}
interface Person {
  who: string
  device: string
  typing: boolean
}
export interface Key {
  shell: string
  line: string
  n: number
}
export type ClientFrame =
  | { t: 'hello'; since?: number; shell?: string; cols: number; rows: number; hold?: true }
  | { t: 'take' }
  | { t: 'leave' }
  | { t: 'in'; data: string; raw?: true; key?: Key }
  | { t: 'wake' }
  | { t: 'size'; cols: number; rows: number }
  | { t: 'start' }
  | { t: 'resume' }
  | { t: 'callback'; url: string }
  | { t: 'image'; id: string; kind: ImageKind; part: string; last: boolean }
export type ServerFrame =
  | {
      t: 'screen'
      seq: number
      cols: number
      rows: number
      data: string
      restored?: Restored
    }
  | { t: 'size'; cols: number; rows: number; by: string | null }
  | { t: 'people'; people: Person[] }
  | { t: 'typed'; who: string; seq: number }
  | { t: 'program'; name: string | null; title: string | null; mark: string | null }
  | { t: 'machine'; state: MachineState; reason?: DownReason }
  | { t: 'link'; up: boolean }
  | { t: 'role'; type: boolean; keys?: true }
  | { t: 'shell'; id: string | null }
  | { t: 'took'; line: string; n: number }
  | { t: 'back'; line: string; n: number }
  | { t: 'ended'; code: number | null }
  | { t: 'refused'; error: Refusal }
  | { t: 'browse'; url: string }
  | { t: 'called'; url: string; status: number }
  | { t: 'image'; id: string; path: string | null }
  | { t: 'note'; note: Note }
  | { t: 'held'; by: string; since: number; taken: boolean }
  | { t: 'hold' }
export const HOLD_GRACE = 30_000
export const HOLD_QUIET = 45_000
type Note = 'restore' | 'disk'
const NOTES: readonly Note[] = ['restore', 'disk']
export const text = (value: ClientFrame | ServerFrame): string => JSON.stringify(value)
export function outFrame(seq: number, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + data.length)
  new DataView(out.buffer).setFloat64(0, seq)
  out.set(data, 8)
  return out
}
export function outOf(bytes: Uint8Array): { seq: number; data: Uint8Array } | null {
  if (bytes.length < 8) return null
  const seq = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getFloat64(0)
  return isCount(seq) ? { seq, data: bytes.subarray(8) } : null
}
export type MachineFrame =
  | { t: 'open'; session: string; cols: number; rows: number; watching?: true }
  | { t: 'in'; session: string; data: Uint8Array; key?: Key }
  | { t: 'size'; session: string; cols: number; rows: number }
  | { t: 'want'; session: string; since: number }
  | { t: 'close'; session: string }
  | { t: 'sleep' }
  | { t: 'callback'; session: string; url: string }
  | { t: 'image'; session: string; id: string; kind: ImageKind; data: Uint8Array; last: boolean }
  | { t: 'ping' }
  | { t: 'restart' }
  | { t: 'list' }
export interface SessionNow {
  session: string
  program: string | null
  title: string | null
  alive: boolean
  at: number | null
}
const MOST_LISTED = 64
export type OrdendFrame =
  | { t: 'out'; session: string; seq: number; data: Uint8Array }
  | {
      t: 'screen'
      session: string
      seq: number
      cols: number
      rows: number
      data: string
      restored?: Restored
    }
  | {
      t: 'program'
      session: string
      name: string | null
      title: string | null
      mark: string | null
    }
  | { t: 'ended'; session: string; code: number | null }
  | { t: 'shell'; session: string; id: string | null }
  | { t: 'took'; session: string; line: string; n: number }
  | { t: 'activity'; activity: Activity }
  | { t: 'saved' }
  | { t: 'browse'; session: string; url: string }
  | { t: 'called'; session: string; url: string; status: number }
  | { t: 'image'; session: string; id: string; path: string | null }
  | { t: 'pong' }
  | { t: 'sessions'; sessions: SessionNow[] }
export const PING_EVERY = 5_000
export const QUIET_FOR = 20_000
export const SILENT_FOR = 40_000
export const linkFrame = (value: MachineFrame | OrdendFrame): Uint8Array => frame(value)
const LONGEST_ID = 200
const LONGEST_TITLE = 1024
const MOST_SCREEN = 32 * 1024 * 1024
type Fields = Record<string, unknown>
const isRecord = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= LONGEST_ID
const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const isCells = (value: unknown): value is number => isCount(value) && value >= 1 && value <= MOST_CELLS
const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isShort = (value: unknown): value is string | null =>
  value === null || (typeof value === 'string' && value.length <= LONGEST_TITLE)
const isCode = (value: unknown): value is number | null =>
  value === null || (typeof value === 'number' && Number.isSafeInteger(value))
const isScreen = (value: unknown): value is string => typeof value === 'string' && value.length <= MOST_SCREEN
const isStatus = (value: unknown): value is number => isCount(value) && value <= 999
const isPathOrNone = (value: unknown): value is string | null =>
  value === null || (typeof value === 'string' && value.startsWith('/') && value.length <= LONGEST_TITLE)
const isPart = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= MOST_INPUT && /^[A-Za-z0-9+/]*={0,2}$/.test(value)
function keyOf(value: unknown): Key | null {
  if (!isRecord(value)) return null
  const { shell, line, n } = value
  return isId(shell) && isId(line) && isCount(n) ? { shell, line, n } : null
}
function inOf<T extends object>(value: Fields, read: T): (T & { key?: Key }) | null {
  if (value.key === undefined) return read
  const key = keyOf(value.key)
  return key && { ...read, key }
}
const oneOf = <T>(list: readonly T[], value: unknown): value is T => list.some((one) => one === value)
function parsed(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}
function restoredOf(value: unknown): Restored | null {
  if (!isRecord(value) || !isTime(value.at) || !isShort(value.program)) return null
  return { at: value.at, program: value.program }
}
function screenOf(
  value: Fields,
): { seq: number; cols: number; rows: number; data: string; restored?: Restored } | null {
  const { seq, cols, rows, data } = value
  if (!isCount(seq) || !isCells(cols) || !isCells(rows) || !isScreen(data)) return null
  if (value.restored === undefined) return { seq, cols, rows, data }
  const restored = restoredOf(value.restored)
  return restored ? { seq, cols, rows, data, restored } : null
}
function sessionNowOf(value: unknown): SessionNow | null {
  if (!isRecord(value)) return null
  const { session, program, title, alive, at } = value
  if (!isId(session) || !isShort(program) || !isShort(title) || typeof alive !== 'boolean') return null
  return at === null || isCount(at) ? { session, program, title, alive, at } : null
}
function programOf(value: Fields): { name: string | null; title: string | null; mark: string | null } | null {
  const { name, title, mark } = value
  if (!isShort(name) || !isShort(title) || !(mark === null || isId(mark))) return null
  return { name, title, mark }
}
function personOf(value: unknown): Person | null {
  if (!isRecord(value) || !isId(value.who) || !isId(value.device)) return null
  if (typeof value.typing !== 'boolean') return null
  return { who: value.who, device: value.device, typing: value.typing }
}
function activityOf(value: unknown): Activity | null {
  if (!isRecord(value)) return null
  const { at, output, cpu, net, homeBytes, disk } = value
  if (!isTime(at) || !isCount(output) || !isCount(net) || !isCount(homeBytes)) return null
  if (typeof cpu !== 'number' || !Number.isFinite(cpu) || cpu < 0) return null
  if (disk === undefined) return { at, output, cpu, net, homeBytes }
  if (!isRecord(disk) || !isCount(disk.used) || !isCount(disk.total)) return null
  return { at, output, cpu, net, homeBytes, disk: { used: disk.used, total: disk.total } }
}
export function clientFrameOf(raw: string): ClientFrame | null {
  const value = parsed(raw)
  if (!isRecord(value)) return null
  switch (value.t) {
    case 'hello': {
      const { since, shell, cols, rows } = value
      if (!isCells(cols) || !isCells(rows)) return null
      if (since !== undefined && !isCount(since)) return null
      if (shell !== undefined && !isId(shell)) return null
      return {
        t: 'hello',
        ...(since === undefined ? {} : { since }),
        ...(shell === undefined ? {} : { shell }),
        cols,
        rows,
        ...(value.hold === true ? { hold: true as const } : {}),
      }
    }
    case 'take':
    case 'leave':
    case 'wake':
      return { t: value.t }
    case 'in':
      if (typeof value.data !== 'string' || value.data.length > MOST_INPUT) return null
      return inOf(value, { t: 'in' as const, data: value.data, ...(value.raw === true ? { raw: true as const } : {}) })
    case 'size':
      return isCells(value.cols) && isCells(value.rows) ? { t: 'size', cols: value.cols, rows: value.rows } : null
    case 'start':
    case 'resume':
      return { t: value.t }
    case 'callback':
      return isLoopbackUrl(value.url) ? { t: 'callback', url: value.url } : null
    case 'image': {
      const { id, kind, part, last } = value
      if (!isImageId(id) || !oneOf(IMAGE_KINDS, kind) || !isPart(part)) return null
      return typeof last === 'boolean' ? { t: 'image', id, kind, part, last } : null
    }
    default:
      return null
  }
}
type SessionFrame = Extract<
  ServerFrame,
  { t: 'screen' | 'program' | 'ended' | 'browse' | 'called' | 'image' | 'shell' | 'took' }
>
function sessionFrameOf(value: Fields): SessionFrame | null | undefined {
  switch (value.t) {
    case 'screen': {
      const screen = screenOf(value)
      return screen ? { t: 'screen', ...screen } : null
    }
    case 'program': {
      const program = programOf(value)
      return program ? { t: 'program', ...program } : null
    }
    case 'ended':
      return isCode(value.code) ? { t: 'ended', code: value.code } : null
    case 'shell':
      return value.id === null || isId(value.id) ? { t: 'shell', id: value.id } : null
    case 'took':
      return isId(value.line) && isCount(value.n) ? { t: 'took', line: value.line, n: value.n } : null
    case 'browse':
      return isWebUrl(value.url) ? { t: 'browse', url: value.url } : null
    case 'called':
      return isLoopbackUrl(value.url) && isStatus(value.status)
        ? { t: 'called', url: value.url, status: value.status }
        : null
    case 'image':
      return isImageId(value.id) && isPathOrNone(value.path) ? { t: 'image', id: value.id, path: value.path } : null
    default:
      return undefined
  }
}
export function serverFrameOf(raw: string): ServerFrame | null {
  const value = parsed(raw)
  if (!isRecord(value)) return null
  const shared = sessionFrameOf(value)
  if (shared !== undefined) return shared
  switch (value.t) {
    case 'size': {
      const { cols, rows, by } = value
      if (!isCells(cols) || !isCells(rows) || !(by === null || isId(by))) return null
      return { t: 'size', cols, rows, by }
    }
    case 'people': {
      if (!Array.isArray(value.people) || value.people.length > MOST_SOCKETS) return null
      const people: Person[] = []
      for (const one of value.people) {
        const person = personOf(one)
        if (!person) return null
        people.push(person)
      }
      return { t: 'people', people }
    }
    case 'typed':
      return isId(value.who) && isCount(value.seq) ? { t: 'typed', who: value.who, seq: value.seq } : null
    case 'machine': {
      const { state, reason } = value
      if (!oneOf(MACHINE_STATES, state)) return null
      if (reason === undefined) return { t: 'machine', state }
      return oneOf(DOWN_REASONS, reason) ? { t: 'machine', state, reason } : null
    }
    case 'link':
      return typeof value.up === 'boolean' ? { t: 'link', up: value.up } : null
    case 'role':
      if (typeof value.type !== 'boolean') return null
      return { t: 'role', type: value.type, ...(value.keys === true ? { keys: true as const } : {}) }
    case 'back':
      return isId(value.line) && isCount(value.n) ? { t: 'back', line: value.line, n: value.n } : null
    case 'refused':
      return oneOf(REFUSALS, value.error) ? { t: 'refused', error: value.error } : null
    case 'note':
      return oneOf(NOTES, value.note) ? { t: 'note', note: value.note } : null
    case 'held': {
      const { by, since, taken } = value
      if (typeof by !== 'string' || by.length > LONGEST_TITLE || !isTime(since)) return null
      return typeof taken === 'boolean' ? { t: 'held', by, since, taken } : null
    }
    case 'hold':
      return { t: 'hold' }
    default:
      return null
  }
}
export function machineFrameOf(bytes: Uint8Array): MachineFrame | null {
  const value = unframe(bytes)
  if (!isRecord(value)) return null
  if (value.t === 'sleep' || value.t === 'ping' || value.t === 'restart' || value.t === 'list') return { t: value.t }
  const { session } = value
  if (!isId(session)) return null
  switch (value.t) {
    case 'open':
      if (!isCells(value.cols) || !isCells(value.rows)) return null
      return {
        t: 'open',
        session,
        cols: value.cols,
        rows: value.rows,
        ...(value.watching === true ? { watching: true as const } : {}),
      }
    case 'size':
      return isCells(value.cols) && isCells(value.rows)
        ? { t: 'size', session, cols: value.cols, rows: value.rows }
        : null
    case 'in':
      return value.data instanceof Uint8Array && value.data.length <= MOST_INPUT
        ? inOf(value, { t: 'in' as const, session, data: value.data })
        : null
    case 'want':
      return isCount(value.since) ? { t: 'want', session, since: value.since } : null
    case 'close':
      return { t: 'close', session }
    case 'callback':
      return isLoopbackUrl(value.url) ? { t: 'callback', session, url: value.url } : null
    case 'image': {
      const { id, kind, data, last } = value
      if (!isImageId(id) || !oneOf(IMAGE_KINDS, kind) || typeof last !== 'boolean') return null
      return data instanceof Uint8Array && data.length <= IMAGE_PART
        ? { t: 'image', session, id, kind, data, last }
        : null
    }
    default:
      return null
  }
}
export function ordendFrameOf(bytes: Uint8Array): OrdendFrame | null {
  const value = unframe(bytes)
  if (!isRecord(value)) return null
  switch (value.t) {
    case 'activity': {
      const activity = activityOf(value.activity)
      return activity ? { t: 'activity', activity } : null
    }
    case 'saved':
    case 'pong':
      return { t: value.t }
    case 'sessions': {
      const { sessions } = value
      if (!Array.isArray(sessions) || sessions.length > MOST_LISTED) return null
      const read = sessions.map(sessionNowOf)
      return read.every((one) => one !== null) ? { t: 'sessions', sessions: read } : null
    }
    default:
      break
  }
  const { session } = value
  if (!isId(session)) return null
  if (value.t === 'out') {
    return isCount(value.seq) && value.data instanceof Uint8Array
      ? { t: 'out', session, seq: value.seq, data: value.data }
      : null
  }
  const shared = sessionFrameOf(value)
  return shared ? { ...shared, session } : null
}
