import type { SyncSignIn } from '@orden/contracts'
import { door } from '@orden/markdown/door'
import {
  CodeLate,
  codeInTime,
  deviceSaid,
  fetchInTime,
  imageUrl,
  isRecord,
  isString,
  parsed,
  passing,
  unturned,
} from '../../platform/src/api'
import { Left } from '../../ui-kit/src/api'

export const BASE: string = import.meta.env.VITE_ORDEN_API ?? 'https://orden.so'
const FACE_HASH = /^[a-f0-9]{64}$/
export function faceUrl(hash: string | null | undefined): string | null {
  return hash && FACE_HASH.test(hash) ? imageUrl(`${BASE}/i/${hash}.webp`) : null
}
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: unknown = null,
  ) {
    super(message)
  }
}
export function fromServer(error: unknown): error is ApiError {
  return error instanceof ApiError && isRecord(error.body) && isString(error.body.error)
}
export function turnedDown(error: unknown): boolean {
  return fromServer(error) && error.status !== 401 && !passing(error.status)
}
export class SignIn implements SyncSignIn {
  readonly #token: string
  constructor(
    token: string,
    private readonly now: () => string | null,
  ) {
    this.#token = token
  }
  stands(): boolean {
    return this.now() === this.#token
  }
  lend<T>(to: (token: string) => T): T {
    this.still()
    return to(this.#token)
  }
  async ask<T>(question: (token: string) => Promise<T>): Promise<T> {
    return await this.lend(question).finally(() => this.still())
  }
  private still(): void {
    if (!this.stands()) throw new Left()
  }
}
export type By = SyncSignIn | string
export const through =
  <A extends unknown[], T>(question: (token: string, ...args: A) => Promise<T>) =>
  (by: By, ...args: A): Promise<T> =>
    typeof by === 'string' ? question(by, ...args) : by.ask((token) => question(token, ...args))
interface Options {
  method?: string
  body?: unknown
  device?: string
  raw?: boolean
  within?: number | null
}
const NAMES = new Set(['name', 'nick', 'from', 'fromName', 'space', 'spaceName'])
function plainlyNamed(key: string, value: unknown): unknown {
  if (NAMES.has(key) && isString(value)) return unturned(value)
  if (key !== 'nicks' || !isRecord(value)) return value
  return Object.fromEntries(Object.entries(value).map(([id, nick]) => [id, plainlyNamed('nick', nick)]))
}
export function request<T>(path: string, { token = '', ...options }: Options & { token?: By } = {}): Promise<T> {
  return through((own) => requested<T>(path, own, options))(token)
}
export const signingIn = <T>(path: string, body: object): Promise<T> =>
  requested<T>(path, '', { body }, deviceSaid(null))
const MISSING = new Set([404, 405])
export async function unlessMissing<T>(asked: Promise<T>): Promise<T | null> {
  try {
    return await asked
  } catch (error) {
    if (error instanceof ApiError && MISSING.has(error.status)) return null
    throw error
  }
}
export function goneAlready(error: unknown): null {
  if (fromServer(error) && error.status === 404) return null
  throw error
}
export async function surely<T, D = T>(ask: () => Promise<T>, again: () => Promise<T | D> = ask): Promise<T | D> {
  try {
    return await ask()
  } catch (error) {
    if (turnedDown(error)) throw error
    return await again()
  }
}
export async function answered(
  path: string,
  token: string,
  { headers, ...init }: Omit<RequestInit, 'headers'> & { headers?: Record<string, string> } = {},
  within?: number | null,
): Promise<Response> {
  const bearer = token ? { authorization: `Bearer ${token}` } : {}
  const asked = { cache: 'no-cache', ...init, headers: { ...bearer, ...headers } } as const
  const response = await fetchInTime(`${BASE}${path}`, asked, within)
  if (response.ok) return response
  const body = parsed(await response.text())
  const said = isRecord(body) && isString(body.error) ? body.error : null
  const otherwise =
    response.status >= 500 ? 'could not reach the server - try again' : `request failed (${response.status})`
  throw new ApiError(response.status, said ?? otherwise, body)
}
async function requested<T>(
  path: string,
  token: string,
  { method, body, device, raw, within }: Options,
  headers = device === undefined ? {} : deviceSaid(device),
): Promise<T> {
  if (body !== undefined) headers['content-type'] = 'application/json'
  const init = {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }
  return parsed(await (await answered(path, token, init, within)).text(), raw ? undefined : plainlyNamed) as T
}
type Routes = (typeof import('./routes'))['routes']
let table: Routes | null = null
const routes = door(
  async () => (table = (await codeInTime(import('./routes'))).routes),
  (error) => !(error instanceof CodeLate),
)
export function warmCalls(): Promise<unknown> {
  return routes()
}
type Later<T> = {
  readonly [K in keyof T]: T[K] extends (...args: infer A) => Promise<infer R> ? (...args: A) => Promise<R> : never
}
function calling(name: keyof Routes) {
  return (...args: never[]): Promise<unknown> => {
    const call = (all: Routes) => (all[name] as (...args: never[]) => Promise<unknown>)(...args)
    return table ? call(table) : routes().then(call)
  }
}
export const api = new Proxy({} as Later<Routes>, {
  get: (_nothing, name) => (typeof name === 'string' && name !== 'then' ? calling(name as keyof Routes) : undefined),
})
export const MCP_URL = `${BASE}/mcp`
