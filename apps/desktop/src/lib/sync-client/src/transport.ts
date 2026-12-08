import { frame, unframe } from '@orden/sync-core'
import { indexAnswerOf, type IndexItem, searchAnswerOf, type SearchAnswer, type SearchRequest } from '@orden/scan/wire'
import type { Blobs, Replaced } from './files'
import type { Account, Route } from './world'
import { passing } from '../../platform/src/api'

export class Refused extends Error {
  override name = 'Refused'
  constructor(
    readonly status: number,
    message: string,
    readonly told = true,
  ) {
    super(message)
  }
}
const OCTETS = 'application/octet-stream'
const OUTLIVES_PAGE = 60_000
const leaving = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'
export const FULL = 507
const SIGNED_OUT = 401
const MAY_NOT = 403
const NOT_THERE = 404
function pathOf(route: Route, space: string, body: unknown): string {
  const at = encodeURIComponent(space)
  switch (route) {
    case 'prepare':
    case 'ops':
      return `/v2/spaces/${at}/${route}`
    case 'feed': {
      const since = typeof body === 'object' && body !== null && 'since' in body ? Number(body.since) : 0
      return `/v2/spaces/${at}/feed?since=${String(Number.isFinite(since) ? since : 0)}`
    }
    case 'pull':
    case 'push':
    case 'keep':
      return `/v2/docs/${route}`
  }
}
export interface Reaching {
  base: string
  token: () => string | null
  device: () => string
  deviceId?: () => string | null
  fetch: (request: Request) => Promise<Response>
}
function whoAsks(reaching: Reaching): Record<string, string> {
  const id = reaching.deviceId?.() ?? null
  return { 'x-orden-device': reaching.device(), ...(id ? { 'x-orden-device-id': id } : {}) }
}
export function accountOver(reaching: Reaching): Account {
  return {
    async ask(route, body, space) {
      const token = reaching.token()
      if (!token) return null
      const reading = route === 'feed'
      const bytes = reading ? null : new Uint8Array(frame(body))
      const request = new Request(`${reaching.base}${pathOf(route, space, body)}`, {
        method: reading ? 'GET' : 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          accept: OCTETS,
          ...whoAsks(reaching),
          ...(reading ? {} : { 'content-type': OCTETS }),
        },
        ...(bytes ? { body: bytes, keepalive: leaving() && bytes.byteLength < OUTLIVES_PAGE } : {}),
      })
      let response: Response
      try {
        response = await reaching.fetch(request)
      } catch {
        return null
      }
      if (response.status !== FULL && passing(response.status)) return null
      if (!response.ok) {
        const said: unknown = await response.json().catch(() => null)
        const error = typeof said === 'object' && said !== null && 'error' in said ? String(said.error) : ''
        throw new Refused(response.status, error || `request failed (${String(response.status)})`, error !== '')
      }
      return unframe(new Uint8Array(await response.arrayBuffer()))
    },
  }
}
export function remoteFiles(reaching: Reaching): Pick<Blobs, 'up' | 'down' | 'replace' | 'have'> {
  const send = async (path: string, init: RequestInit, full = false): Promise<Response | null> => {
    const token = reaching.token()
    if (!token) return null
    const headers = new Headers(init.headers)
    headers.set('authorization', `Bearer ${token}`)
    for (const [name, value] of Object.entries(whoAsks(reaching))) headers.set(name, value)
    try {
      const response = await reaching.fetch(new Request(`${reaching.base}${path}`, { ...init, headers }))
      if (full && response.status === FULL) return response
      return passing(response.status) ? null : response
    } catch {
      return null
    }
  }
  return {
    async up(hash, bytes, space) {
      const response = await send(
        `/v2/blobs/${hash}${space ? `?space=${encodeURIComponent(space)}` : ''}`,
        {
          method: 'PUT',
          headers: { 'content-type': OCTETS },
          body: new Uint8Array(bytes),
        },
        true,
      )
      if (response === null || response.status === SIGNED_OUT || response.status === NOT_THERE) return null
      return response.status === FULL ? 'full' : response.ok || response.status === MAY_NOT
    },
    async down(space, id) {
      const response = await send(`/v2/files/${encodeURIComponent(space)}/${encodeURIComponent(id)}`, { method: 'GET' })
      if (response === null) return null
      if (!response.ok) return 'gone'
      return new Uint8Array(await response.arrayBuffer())
    },
    async have(space, hashes) {
      const response = await send('/v2/blobs/have', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ space, hashes }),
      })
      if (!response?.ok) return null
      const said: unknown = await response.json().catch(() => null)
      const kept = typeof said === 'object' && said !== null ? (said as { kept?: unknown }).kept : null
      return Array.isArray(kept) ? new Set(kept.filter((one) => typeof one === 'string')) : null
    },
    async replace(space, id, hash, base) {
      const response = await send(`/v2/files/${encodeURIComponent(space)}/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ hash, base }),
      })
      if (response === null) return null
      if (response.status === 404 || response.status === 403) {
        const said: unknown = await response.json().catch(() => null)
        if (typeof said !== 'object' || said === null || !('error' in said)) return null
        if (response.status === 403) return { refused: 'role' }
        return 'blob' in said ? { lost: true } : { gone: true }
      }
      if (!response.ok) return null
      const said: unknown = await response.json().catch(() => null)
      if (typeof said !== 'object' || said === null) return null
      if ('moved' in said) return said as Extract<Replaced, { moved: unknown }>
      if ('ok' in said && 'seq' in said) return { ok: true, seq: Number(said.seq) }
      return null
    },
  }
}
export interface Reading {
  index(space: string, ids: readonly string[]): Promise<IndexItem[] | 'missing' | null>
  search(space: string, request: SearchRequest): Promise<SearchAnswer | 'missing' | null>
}
export function readingOver(reaching: Reaching): Reading {
  const ask = async (space: string, route: 'index' | 'search', body: object) => {
    const token = reaching.token()
    if (!token) return null
    let response: Response
    try {
      response = await reaching.fetch(
        new Request(`${reaching.base}/v2/spaces/${encodeURIComponent(space)}/${route}`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${token}`,
            'content-type': 'application/json',
            ...whoAsks(reaching),
          },
          body: JSON.stringify(body),
        }),
      )
    } catch {
      return null
    }
    const said: unknown = await response.json().catch(() => undefined)
    if (response.status === 404) {
      const sentence = typeof said === 'object' && said !== null && 'error' in said
      return sentence ? null : 'missing'
    }
    return response.ok ? said : null
  }
  return {
    async index(space, ids) {
      const said = await ask(space, 'index', { ids })
      return said === null || said === 'missing' ? said : indexAnswerOf(said)
    },
    async search(space, request) {
      const said = await ask(space, 'search', request)
      return said === null || said === 'missing' ? said : searchAnswerOf(said)
    },
  }
}
