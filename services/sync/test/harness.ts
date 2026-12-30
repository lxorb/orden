import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { wholeText } from '@orden/contracts'
import { vi } from 'vitest'
import app from './app'
import { eraseAccount } from '../src/sync-server-engine/src/api'
import { newGuest } from '../src/sync-server/src/guests'
import type { Env } from '../src/sync-server/src/types'
import { UNTIL_THE_NEXT_APP_RELEASE } from '../src/sync-server/src/under'
import { type TestEnv, testEnv as bareEnv } from '../src/sync-server/test/fakes'
import { running } from './room'
import { type Shut, shutOf } from './upgrades'

export { type TestEnv }
export function testEnv(overrides: Partial<Env> = {}): TestEnv {
  const env = bareEnv(overrides)
  if (!('ROOMS' in overrides)) env.ROOMS = running(env).ROOMS
  return env
}
export const revOf = (text: string): string => wholeText(text).rev
interface UserView {
  id: string
  email: string
  name: string | null
  setupOwed?: true
}
interface DnsRecord {
  type: string
  name: string
  value: string
  note?: string
}
interface BookmarkView {
  kind: string
  path: string
  text: string
}
interface SpaceFileView {
  path: string
  hash: string
}
interface SpaceView {
  id: string
  name: string
  position: number
  icon: string | null
  tint: string | null
  role: string
  admin: boolean
  shared: boolean
  chats: boolean
  sharedItems: string[]
  sharedWithFolder?: string[]
  onceShared?: boolean
  onceSharedItems?: string[]
  onceSharedFolders?: string[]
  linkedItems?: string[]
  bookmarks: BookmarkView[]
  icons: Record<string, string>
  tints: Record<string, string>
  graph: Record<string, unknown>
  excluded: string[]
  arranged: Record<string, string[]>
  sort: string
  vault: string | null
  archived: Record<string, number>
  createdAt: number
  updatedAt: number
  blog: {
    enabled: boolean
    subdomain: string | null
    domain: string | null
    title: string | null
    note: string | null
    dns: DnsRecord[]
    site: {
      rules: { include: string[]; exclude: string[]; otherwise: string }
      description?: string
      image?: string
      icon?: string
      password: boolean
    }
  }
}
interface NoteView {
  id: string
  path: string
  seq: number
  version: number
  updatedAt: number
  deleted: boolean
  size: number
  hash: string
}
interface ClientView {
  id: string
  name: string
  readOnly: boolean
  createdAt: number
  lastUsedAt: number | null
}
export interface Reply {
  locked: string[]
  error: string
  error_description: string
  ok: boolean
  token: string
  user: UserView
  resendIn: number
  code: boolean
  settings: Record<string, unknown>
  password: { hash: string } | null
  key: { set: boolean; tail: string }
  set: boolean
  tail: string
  models: string[]
  answer: string
  said: string | null
  language: string
  used: number
  limit: number
  hash: string
  stored: boolean
  answers: { id: string; note: string; path: string; at: number; answers: Record<string, string> }[]
  pages: number
  before: number
  adds: string[]
  removes: string[]
  space: SpaceView
  spaces: SpaceView[]
  bookmarks: BookmarkView[]
  icons: Record<string, string>
  tints: Record<string, string>
  graph: Record<string, unknown>
  excluded: string[]
  arranged: Record<string, string[]>
  archived: Record<string, number>
  sort: string
  vault: string | null
  files: SpaceFileView[]
  missing: string[]
  deleted: string[]
  available: boolean
  reason: string
  domain: string | null
  state: string
  detail: string | null
  dns: DnsRecord[]
  waiting: boolean
  declined: boolean
  guest: { id: string; name: string }
  item: { id: string; role: string }
  note: NoteView
  notes: NoteView[]
  content: string
  cursor: number
  more: boolean
  exists: boolean
  readOnly: boolean
  createdAt: number | null
  lastUsedAt: number | null
  clients: ClientView[]
  issuer: string
  authorization_endpoint: string
  token_endpoint: string
  registration_endpoint: string
  response_types_supported: string[]
  grant_types_supported: string[]
  token_endpoint_auth_methods_supported: string[]
  code_challenge_methods_supported: string[]
  scopes_supported: string[]
  client_id_metadata_document_supported: boolean
  authorization_response_iss_parameter_supported: boolean
  resource: string
  resource_name: string
  authorization_servers: string[]
  client_id: string
  client_secret: string
  client_name: string
  redirect_uris: string[]
  token_endpoint_auth_method: string
  access_token: string
  refresh_token: string
  token_type: string
  expires_in: number
  scope: string
  sites: { site: string; label: string; seen: number; hash: string | null }[]
}
export interface ShareView {
  owner: { email: string; name: string | null }
  item: { id: string; path: string } | null
  members: {
    email: string | null
    guest: string | null
    name: string | null
    role: string
    admin?: boolean
    pending: boolean
  }[]
  requests: {
    email: string | null
    guest: string | null
    name: string | null
    role: string
    at: number
  }[]
  link: { url: string; role: string; mode: string } | null
  seats: { used: number; most: number } | null
  mailed: boolean
  error: string
}
export interface JoinView {
  kind: string
  space: string
  note: string | null
  role: string
  email: string | null
  asks: boolean
  from: string | null
  error: string
}
export interface TrashView {
  spaces: { id: string; name: string; deletedAt: number; purgeAt: number; notes: number }[]
  notes: {
    id: string
    spaceId: string
    spaceName: string
    path: string
    deletedAt: number
    purgeAt: number
    deletedBy?: string
  }[]
}
export interface RpcView {
  jsonrpc: string
  id: number | string | null
  result: {
    protocolVersion: string
    capabilities: { tools: Record<string, unknown> }
    serverInfo: { name: string; version: string }
    tools: { name: string; description: string; inputSchema: Record<string, unknown> }[]
    content: { type: string; text: string; data?: string }[]
    isError?: boolean
  }
  error: { code: number; message: string }
}
export interface CallOptions {
  method?: string
  body?: unknown
  raw?: BodyInit
  headers?: Record<string, string>
  token?: string
  host?: string
  cf?: Record<string, unknown>
  settles?: true
}
export interface Answer<T> {
  status: number
  json: T
  text: string
  headers: Headers
  shut: Shut | null
}
export function sources(): { name: string; text: string }[] {
  const root = fileURLToPath(new URL('../src/', import.meta.url))
  const under = (folder: string): string[] =>
    readdirSync(root + folder).flatMap((name) =>
      statSync(root + folder + name).isDirectory() ? under(`${folder}${name}/`) : [folder + name],
    )
  return under('')
    .filter((name) => name.endsWith('.ts') && !name.includes('/test/'))
    .map((name) => ({ name, text: readFileSync(root + name, 'utf8') }))
}
export async function stored(env: Env, hash: string): Promise<number> {
  return (await env.NOTES.head(`blobs/${hash}`)) ? 200 : 404
}
export async function call<T = Reply>(env: Env, path: string, options: CallOptions = {}): Promise<Answer<T>> {
  const host = options.host ?? 'orden.so'
  const headers: Record<string, string> = {}
  if (options.body !== undefined) headers['content-type'] = 'application/json'
  if (options.token) headers.authorization = `Bearer ${options.token}`
  Object.assign(headers, options.headers ?? {})
  const method = options.method ?? (options.body === undefined && options.raw === undefined ? 'GET' : 'POST')
  const body = options.raw ?? (options.body === undefined ? null : JSON.stringify(options.body))
  const request = new Request(`https://${host}${path}`, { method, headers, body })
  if (options.cf) Object.defineProperty(request, 'cf', { value: options.cf })
  const later: Promise<unknown>[] = []
  const context =
    options.settles && ({ waitUntil: (work: Promise<unknown>) => later.push(work) } as unknown as ExecutionContext)
  const response = await app.fetch(request, env, context)
  for (const work of later) await work
  const text = await response.text()
  let json: unknown = null
  try {
    json = JSON.parse(text)
  } catch {
    // Blog responses are HTML.
  }
  return { status: response.status, json: json as T, text, headers: response.headers, shut: shutOf(response) }
}
export const rpc = (env: Env, token: string, method: string, params?: object): Promise<Answer<RpcView>> =>
  call<RpcView>(env, '/mcp', { token, body: { jsonrpc: '2.0', id: 1, method, params } })
export async function toolSays(env: Env, token: string, name: string, args: object = {}): Promise<string> {
  const { json } = await rpc(env, token, 'tools/call', { name, arguments: args })
  return json.result.content[0]?.text ?? ''
}
export async function chatsOn(env: Env, token: string, space: string, on = true): Promise<void> {
  const answer = await call(env, `/v2/chats/spaces/${space}`, { method: 'PUT', token, body: { on } })
  if (answer.status !== 200) throw new Error(`chats stayed ${on ? 'off' : 'on'}: ${answer.text}`)
}
export async function mail(work: () => Promise<unknown>): Promise<string> {
  const logged: string[] = []
  const original = console.log
  console.log = (message: string) => {
    logged.push(message)
  }
  try {
    await work()
  } finally {
    console.log = original
  }
  return logged.join('\n')
}
export function codeIn(said: string): string {
  const found = /(\d{3}) (\d{3})/.exec(said)
  if (!found) throw new Error(`no code was sent:\n${said}`)
  return `${found[1]}${found[2]}`
}
export function keepsFiles(env: TestEnv, space: string, files: readonly { path: string; hash: string }[]): void {
  env.db.prepare('update spaces set files = ? where id = ?').run(JSON.stringify(files), space)
}
export async function logged(work: () => Promise<unknown>): Promise<string[]> {
  const lines: string[] = []
  vi.spyOn(console, 'error').mockImplementation((line: unknown) => {
    lines.push(String(line))
  })
  await work()
  return lines
}
export async function signIn(env: Env, email: string, guest?: string): Promise<string> {
  const sent = await mail(() => call(env, '/v1/auth/code', { body: { email } }))
  const verified = await call(env, '/v1/auth/verify', {
    body: { email, code: codeIn(sent), ...(guest ? { guest } : {}) },
  })
  if (verified.status !== 200) throw new Error(`sign-in failed: ${verified.text}`)
  return verified.json.token
}
export async function deleteAccount(env: Env, token: string): Promise<Answer<Reply>> {
  const sent = await mail(() => call(env, '/v1/account/delete/code', { token, body: {} }))
  const { json } = await call<{ ticket: string }>(env, '/v1/account/delete/verify', {
    token,
    body: { code: codeIn(sent) },
  })
  return call(env, '/v1/account', { method: 'DELETE', token, body: { ticket: json.ticket } })
}
export const PAST_GUEST_SINCE = UNTIL_THE_NEXT_APP_RELEASE.wholeSpaceGuestsFromBefore
interface PastGuest {
  waiting?: boolean
  email?: string | null
  since?: number
}
export async function pastGuest(
  env: TestEnv,
  space: string,
  role: 'write' | 'read' = 'write',
  { waiting = false, email = null, since = PAST_GUEST_SINCE }: PastGuest = {},
): Promise<{ token: string; id: string }> {
  const made = await newGuest(env, 'Windows', email, email)
  await env.DB.batch(made.arrives)
  env.db
    .prepare(
      `insert into guest_members (space_id, guest_id, item, role, joined_at, created_at)
       values (?, ?, '', ?, ?, ?)`,
    )
    .run(space, made.guest.id, role, waiting ? null : Date.now(), since)
  return { token: made.token, id: made.guest.id }
}
export function file(size: number, seed = 0): { bytes: Uint8Array; hash: string } {
  const bytes = new Uint8Array(size).fill(seed)
  return { bytes, hash: createHash('sha256').update(bytes).digest('hex') }
}
export async function invitation(
  env: Env,
  token: string,
  space: string,
  email: string,
  role: 'write' | 'read' = 'write',
  item = '',
): Promise<string> {
  const sent = await mail(() =>
    call(env, `/v1/spaces/${space}/share/invite${item ? `?item=${item}` : ''}`, {
      token,
      body: { email, role },
    }),
  )
  const link = /\/join\/([a-f0-9]+)/.exec(sent)?.[1]
  if (!link) throw new Error(`no invitation was sent:\n${sent}`)
  return link
}
export async function joined(
  env: Env,
  owner: string,
  space: string,
  email: string,
  role: 'write' | 'read' = 'write',
  { as, item }: { as?: string; item?: string } = {},
): Promise<string> {
  const link = await invitation(env, owner, space, email, role, item)
  const token = as ?? (await signIn(env, email))
  await call(env, `/v1/join/${link}`, { method: 'POST', token })
  return token
}
export async function eraseNow(env: TestEnv, { id, email }: { id: string; email: string }): Promise<void> {
  env.db.prepare('update users set delete_after = 1 where id = ?').run(id)
  await eraseAccount(env, { id, email, name: null, created_at: 1 })
}
export function asBeforeTheTree(env: TestEnv): void {
  env.db.exec('update spaces set prepared_at = null')
}
