import { door } from '@orden/markdown/door'

const SOURCE = /^view-source:/i
export function isWebAddress(url: string): boolean {
  const inner = url.replace(SOURCE, '')
  if (inner !== url) return !SOURCE.test(inner) && isWebAddress(inner)
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
  return !['tauri.localhost', 'ipc.localhost', 'asset.localhost', 'orden.localhost'].includes(
    parsed.hostname.toLowerCase().replace(/\.+$/, ''),
  )
}
export function isExtensionPage(url: string): boolean {
  return /^chrome-extension:\/\/[a-p]{32}\//.test(url)
}
const decoder = door(() => import('./idn'))
const listeners = new Set<() => void>()
let reading: ((host: string) => string) | null = null
let asking: Promise<void> | null = null
let tracked: (() => void) | null = null
export function hostsTrackedBy(track: () => void): void {
  tracked = track
}
export function onHostsRead(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export function hostsReadFor(text: string): Promise<void> {
  if (reading || !/xn--/i.test(text)) return Promise.resolve()
  asking ??= decoder().then(
    (idn) => {
      reading = idn.readHost
      for (const listener of listeners) listener()
    },
    () => {
      asking = null
    },
  )
  return asking
}
export function readable(host: string): string {
  if (!host.includes('xn--')) return host
  if (reading) return reading(host)
  tracked?.()
  void hostsReadFor(host)
  return host
}
export function shownHost(url: string): string {
  try {
    return readable(new URL(url).hostname).replace(/^www\./i, '') || url
  } catch {
    return url
  }
}
function fileName(said: string): string {
  try {
    return decodeURIComponent(said)
  } catch {
    return said
  }
}
function origin(url: string, read: (host: string) => string): string {
  if (SOURCE.test(url)) return `view-source:${origin(url.replace(SOURCE, ''), read)}`
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return url
  }
  if (parsed.protocol === 'orden:') return url
  if (parsed.protocol === 'file:') return fileName(parsed.pathname.split('/').pop() ?? '')
  const host = read(parsed.host).replace(/^www\./i, '')
  return parsed.protocol === 'http:' ? `http://${host}` : host
}
export const plainOrigin = (url: string): string => origin(url, readable)
export const originKey = (url: string): string => origin(url, (host) => host)
export function favicon(address: string): string | null {
  try {
    return new URL('/favicon.ico', address).href
  } catch {
    return null
  }
}
export function keysOf(url: string | null | undefined): [string, string] | null {
  if (!url) return null
  try {
    const at = new URL(url)
    if (at.protocol !== 'https:' && at.protocol !== 'http:') return null
    return [at.origin + at.pathname, at.origin]
  } catch {
    return null
  }
}
export function droppedAddress(read: (type: string) => string): string | null {
  const listed = read('text/uri-list')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line && !line.startsWith('#'))
  for (const one of [listed, read('text/plain').trim()]) {
    if (one && isWebAddress(one)) return one
  }
  return null
}
