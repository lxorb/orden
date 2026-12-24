import { createHash } from 'node:crypto'
import type { Mode, Order } from '../../services/sync/test/power-worker.ts'

const DAY = 24 * 60 * 60 * 1000
const NIGHTLY = '0 3 * * *'
const OF_THE_MOMENT = new Set(['limits', 'mailed', 'mailed_days', 'login_codes', 'usage_days', 'pass_seq'])
type Json = Record<string, unknown>
export interface Answer {
  status: number
  json: Json
  text: string
}
interface Dump {
  rows: Record<string, Json[]>
  objects: { key: string; size: number }[]
}
const SWEPT_WITHIN_A_MONTH = new Set(['unused_blobs', 'leftovers', 'tree_ops', 'blobs', 'space_blobs', 'cached'])
export interface Struck {
  names: string[]
  dropped: string[]
  off: boolean
}
export const shaOf = (bytes: string): string => createHash('sha256').update(bytes).digest('hex')
export class World {
  readonly ids: Record<string, string> = {}
  readonly tokens: Record<string, string> = {}
  private readonly origin: string
  constructor(origin: string) {
    this.origin = origin
  }
  async power<T = unknown>(order: Order): Promise<T> {
    const response = await fetch(`${this.origin}/power`, { method: 'POST', body: JSON.stringify(order) })
    if (!response.ok) throw new Error(`${order.do}: ${await response.text()}`)
    return (await response.json()) as T
  }
  async ask(who: string | null, method: string, path: string, body?: Json | string, type?: string): Promise<Answer> {
    const token = who === null ? null : (this.tokens[who] ?? who)
    const response = await fetch(this.origin + path, {
      method,
      redirect: 'manual',
      headers: {
        ...(token === null ? {} : { authorization: `Bearer ${token}` }),
        ...(body === undefined ? {} : { 'content-type': type ?? 'application/json' }),
      },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    })
    const text = await response.text()
    let json: Json
    try {
      json = JSON.parse(text) as Json
    } catch {
      json = {}
    }
    return { status: response.status, json, text }
  }
  async sure(...given: Parameters<World['ask']>): Promise<Json> {
    const answer = await this.ask(...given)
    if (answer.status >= 300) throw new Error(`${given[1]} ${given[2]}: ${String(answer.status)} ${answer.text}`)
    return answer.json
  }
  async lastMail(to: string): Promise<string> {
    const mails = await this.power<{ to: string; subject: string; text: string }[]>({ do: 'mails' })
    return mails.findLast((one) => one.to === to)?.text ?? ''
  }
  async codeFor(email: string): Promise<string> {
    return (
      /(\d{3}) (\d{3})/
        .exec(await this.lastMail(email))
        ?.slice(1)
        .join('') ?? ''
    )
  }
  async signIn(who: string, email = `${who}@example.com`): Promise<void> {
    await this.sure(null, 'POST', '/v1/auth/code', { email })
    const code = await this.codeFor(email)
    this.tokens[who] = String((await this.sure(null, 'POST', '/v1/auth/verify', { email, code })).token)
  }
  async space(who: string, name: string): Promise<string> {
    const { space } = await this.sure(who, 'POST', '/v1/spaces', { name })
    return (this.ids[name] = (space as { id: string }).id)
  }
  async note(who: string, space: string, path: string, content: string): Promise<string> {
    const made = await this.sure(who, 'POST', `/v1/spaces/${this.ids[space] ?? space}/notes`, { path, content })
    return (this.ids[path] = (made.note as { id: string }).id)
  }
  async blob(who: string, bytes: string, space?: string): Promise<string> {
    const hash = shaOf(bytes)
    const to = `/v2/blobs/${hash}${space ? `?space=${this.ids[space] ?? space}` : ''}`
    await this.sure(who, 'PUT', to, bytes, 'application/octet-stream')
    return hash
  }
  id(name: string): string {
    const known = this.ids[name]
    if (!known) throw new Error(`nothing is called ${name}`)
    return known
  }
  async arm(at: number, mode: Mode = 'cut'): Promise<void> {
    await this.power({ do: 'arm', at, mode })
  }
  async idle(): Promise<Struck> {
    return await this.power<Struck>({ do: 'idle' })
  }
  async restart(): Promise<void> {
    await this.power({ do: 'restart' })
  }
  async ahead(days: number): Promise<void> {
    await this.power({ do: 'ahead', by: days * DAY })
  }
  async cron(which = NIGHTLY): Promise<void> {
    await this.power({ do: 'cron', which })
  }
  async settle(): Promise<void> {
    await this.idle()
    await this.cron('* * * * *')
    await this.cron()
    await this.ahead(1.1)
    await this.cron('* * * * *')
    await this.cron()
    await this.ahead(5)
    await this.cron()
    await this.cron()
    await this.idle()
  }
  async state(people: readonly string[]): Promise<string[]> {
    const seen: string[] = []
    for (const who of people) seen.push(...(await this.seenBy(who)))
    const soon = plain(await this.power<Dump>({ do: 'dump' }), seen, SWEPT_WITHIN_A_MONTH)
    for (let week = 0; week < 7; week++) {
      await this.ahead(7)
      await this.cron()
    }
    await this.idle()
    const late = plain(await this.power<Dump>({ do: 'dump' }), [])
    return [...[...soon].sort(), ...[...late].map((one) => `after weeks ${one}`).sort()]
  }
  private async seenBy(who: string): Promise<string[]> {
    const seen: string[] = []
    const look = async (path: string) => {
      const { status, json } = await this.ask(who, 'GET', path)
      seen.push(`${who} sees ${path} ${String(status)} ${JSON.stringify(json)}`)
      return json
    }
    const spaces = ((await look('/v1/spaces')).spaces ?? []) as { id: string }[]
    for (const { id } of spaces) {
      const { notes = [] } = (await look(`/v1/spaces/${id}/changes?since=0`)) as { notes?: { id: string }[] }
      for (const note of notes) await look(`/v1/notes/${note.id}`)
      await look(`/v1/spaces/${id}/share`)
    }
    await look('/v1/shared')
    await look('/v1/trash')
    return seen
  }
}
const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g
function* plain(dump: Dump, seen: readonly string[], unlike?: ReadonlySet<string>): Generator<string> {
  const names = new Map<string, string>()
  const name = (table: string, of: (row: Json) => string) => {
    for (const row of dump.rows[table] ?? []) names.set(String(row.id), `<${of(row)}>`)
  }
  name('users', (row) => `person ${String(row.email)}`)
  name('guests', (row) => `guest ${String(row.name)}`)
  name('spaces', (row) => `space ${String(row.name)}`)
  name('folders', (row) => `folder ${String(row.name)}`)
  name('notes', (row) => `note ${String(row.path)}`)
  const contents = new Set<string>()
  for (const [table, column] of [
    ['blobs', 'hash'],
    ['notes', 'hash'],
    ['note_versions', 'hash'],
    ['unused_blobs', 'hash'],
    ['space_blobs', 'hash'],
  ] as const) {
    for (const row of dump.rows[table] ?? []) contents.add(String(row[column]))
  }
  const said = (text: string) =>
    text
      .replace(ID, (id) => names.get(id) ?? '<id>')
      .replace(/\b[0-9a-f]{64}\b/g, (hash) => (contents.has(hash) ? hash.slice(0, 8) : '<token>'))
      .replace(/\b1[6-9]\d{11}(\.\d+)?\b/g, '<time>')
      .replace(/(session|program):[0-9a-f]{16}/g, '$1')
      .replace(/\bphone [a-z]+/g, 'phone')
      .replace(/\/p\/[^"\s]+|"slug":"[^"]+"/g, '<slug>')
  for (const [table, rows] of Object.entries(dump.rows)) {
    if (OF_THE_MOMENT.has(table) || unlike?.has(table)) continue
    for (const row of rows) yield said(`${table} ${JSON.stringify(row)}`)
  }
  const living = new Set((dump.rows.notes ?? []).map((row) => `spaces/${String(row.space_id)}/${String(row.id)}`))
  for (const { key, size } of dump.objects) if (!unlike && !living.has(key)) yield said(`object ${key} ${String(size)}`)
  for (const one of seen) yield said(one)
}
