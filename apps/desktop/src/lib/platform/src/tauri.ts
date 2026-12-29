import { needPort } from '@orden/contracts'
import type { SpaceLinks } from '@orden/scan/note'
import type { Command, Gives, Sent } from '../../crate/src/api'
import { assetPlace, placedAsset } from './asset-route'
import { normalise } from './web-paths'

interface Host {
  __TAURI_INTERNALS__?: {
    metadata?: { currentWindow?: { label?: string } }
    convertFileSrc?: (path: string) => string
  }
  __TAURI_OS_PLUGIN_INTERNALS__?: Partial<Record<string, string>>
}
const host = (): Host => (typeof window === 'undefined' ? {} : (window as Host))
export const isNative = '__TAURI_INTERNALS__' in host()
export const systemFacts = (): Partial<Record<string, string>> => host().__TAURI_OS_PLUGIN_INTERNALS__ ?? {}
export function platform(): string {
  const found = systemFacts().platform ?? ''
  if (!found && isNative) {
    console.error(
      'Orden cannot tell which operating system it is on: window.__TAURI_OS_PLUGIN_INTERNALS__.platform is not there, and the os plugin registered in src-tauri/src/lib.rs is what writes it.',
    )
  }
  return found
}
export const isMobile = isNative && ['android', 'ios'].includes(platform())
export const isDesktop = isNative && !isMobile
if (isNative) void import('../../crate/src/api')
export const asking = new Map<number, { command: string; at: number }>()
let calls = 0
export const internal: {
  routed: ((command: string, args?: Record<string, unknown>) => boolean) | null
  file: ((path: string) => string | null) | null
} = { routed: null, file: null }
const SPACE_COMMANDS = new Set(['list_spaces', 'create_space', 'rename_space'])
export function invoke(command: 'scan_links', args: { root: string }): Promise<SpaceLinks>
export function invoke<K extends Command>(command: K, ...sent: Sent<K>): Promise<Gives<K>>
export async function invoke<K extends Command>(command: K | 'scan_links', ...sent: Sent<K>): Promise<unknown> {
  const args = sent[0] as Record<string, unknown> | undefined
  if (!isNative) return needPort('backend.web').invoke(command, args)
  if (command === 'scan_links' || internal.routed?.(command, args) || (isDesktop && SPACE_COMMANDS.has(command))) {
    return needPort('backend.internal').invoke(command, args)
  }
  const call = ++calls
  asking.set(call, { command, at: performance.now() })
  try {
    const { invoke } = await import('../../crate/src/api')
    return await invoke(command, ...sent)
  } finally {
    asking.delete(call)
  }
}
interface WindowLike {
  minimize(): Promise<void>
  toggleMaximize(): Promise<void>
  isMaximized(): Promise<boolean>
  setFullscreen(on: boolean): Promise<void>
  isFullscreen(): Promise<boolean>
  setAlwaysOnTop(on: boolean): Promise<void>
  outerPosition(): Promise<{ x: number; y: number }>
  outerSize(): Promise<{ width: number; height: number }>
  scaleFactor(): Promise<number>
  close(): Promise<void>
  destroy(): Promise<void>
  onCloseRequested(handler: (event: { preventDefault(): void }) => void): Promise<() => void>
  onResized(handler: () => void): Promise<() => void>
}
const browserWindow: WindowLike = {
  minimize: () => Promise.resolve(),
  toggleMaximize: () => Promise.resolve(),
  isMaximized: () => Promise.resolve(false),
  setFullscreen: async (on: boolean) => {
    if (on) await document.documentElement.requestFullscreen().catch(() => undefined)
    else await document.exitFullscreen().catch(() => undefined)
  },
  isFullscreen: () => Promise.resolve(document.fullscreenElement !== null),
  setAlwaysOnTop: () => Promise.resolve(),
  outerPosition: () => Promise.resolve({ x: 0, y: 0 }),
  outerSize: () => Promise.resolve({ width: window.innerWidth, height: window.innerHeight }),
  scaleFactor: () => Promise.resolve(window.devicePixelRatio),
  close: () => Promise.resolve(),
  destroy: () => Promise.resolve(),
  onCloseRequested: (handler) => {
    const listener = (event: BeforeUnloadEvent) => {
      const asked = { prevent: false }
      handler({
        preventDefault: () => {
          asked.prevent = true
        },
      })
      if (asked.prevent) event.preventDefault()
    }
    window.addEventListener('beforeunload', listener)
    return Promise.resolve(() => window.removeEventListener('beforeunload', listener))
  },
  onResized: (handler) => {
    window.addEventListener('resize', handler)
    return Promise.resolve(() => window.removeEventListener('resize', handler))
  },
}
export async function currentWindow(): Promise<WindowLike> {
  if (!isNative) return browserWindow
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  return Object.assign(Object.create(getCurrentWindow()) as WindowLike, {
    setFullscreen: (on: boolean) => invoke('window_fullscreen', { on }),
    isFullscreen: () => invoke('window_is_fullscreen'),
    destroy: () => invoke('window_end'),
  })
}
function numbered(label: string | undefined): number | null {
  if (label === 'main') return 0
  const number = /^orden-(\d+)$/.exec(label ?? '')?.[1]
  return number === undefined ? null : Number(number)
}
export async function livingWindows(): Promise<number[]> {
  if (!isDesktop) return []
  const { getAllWindows } = await import('@tauri-apps/api/window')
  return (await getAllWindows()).map((one) => numbered(one.label)).filter((one) => one !== null)
}
export function windowNumber(): number {
  return numbered(host().__TAURI_INTERNALS__?.metadata?.currentWindow?.label) ?? 0
}
export const isThisWindow = (label: string) => numbered(label) === windowNumber()
export async function closeWindow(): Promise<void> {
  if (isDesktop) await (await currentWindow()).close()
}
let named: (url: string) => string | null = () => null
export function nameAssetsBy(name: typeof named): void {
  named = name
}
let watched: Promise<void> | null = null
export function assetUrl(path: string): string {
  if (!isNative) return assetPlace(normalise(path))
  if (/\.hei[cf]$/i.test(path)) {
    watched ??= Promise.all([import('./asset-blobs'), import('./bytes')]).then(([{ showAssets }, { fileBytes }]) =>
      showAssets(fileBytes),
    )
    return assetPlace(path)
  }
  const file = internal.file?.(path) ?? path
  return host().__TAURI_INTERNALS__?.convertFileSrc?.(file) ?? file
}
const INLINED = /^(?:data|blob):/i
const WEB = 'https://orden.so'
export function assetPath(url: string): string | null {
  if (!isNative || INLINED.test(url)) return placedAsset(url) ?? named(url)
  if (!URL.canParse(url, WEB)) return null
  const { protocol, hostname, href } = new URL(url, WEB)
  if (protocol !== 'asset:' && hostname !== 'asset.localhost') return null
  const path = href.replace(/^[^/]*\/\/[^/]*\//, '').split(/[?#]/)[0] ?? ''
  try {
    return decodeURIComponent(path) || null
  } catch {
    return path
  }
}
export function joinPath(dir: string, relative: string): string {
  const separator = dir.includes('\\') ? '\\' : '/'
  return `${dir}${separator}${relative.split('/').join(separator)}`
}
const OPENABLE = /^(?:https?|mailto|tel):/i
const LOOSE_START = /^(https?):+[/\\]*(?=[^:/\\])/
export function openableAddress(written: string): string | null {
  const said = written.startsWith('//') ? `https:${written}` : written
  const scheme = OPENABLE.exec(said)?.[0].toLowerCase()
  if (scheme === undefined) return null
  const address = scheme + said.slice(scheme.length)
  if (!scheme.startsWith('http')) return address
  const whole = address.replace(LOOSE_START, '$1://')
  try {
    new URL(whole)
    return whole
  } catch {
    return null
  }
}
async function handedOver(address: string): Promise<true> {
  if (isNative) await (await import('@tauri-apps/plugin-opener')).openUrl(address)
  else window.open(address, '_blank', 'noopener')
  return true
}
export async function openExternal(url: string): Promise<boolean> {
  const address = openableAddress(url)
  if (address === null) return false
  if (!isDesktop) return handedOver(address)
  await invoke('open_address', { address })
  return true
}
export const OWN_SCHEMES = ['orden', 'orden-todo', 'orden-chat', 'orden-track'] as const
const OWN = new RegExp(`^(?:${OWN_SCHEMES.join('|')})://`)
export const isOwnLink = (url: string): boolean => OWN.test(url)
export async function openOwn(url: string): Promise<boolean> {
  if (!isOwnLink(url)) return false
  return handedOver(url).catch(() => false)
}
