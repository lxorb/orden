import { needPort } from '@orden/contracts'
import { assetRoute, assetStorePath } from './asset-route'

const PHONES = new Set<string>(['android', 'ios'])
export const isNative = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
export function platform(): string {
  if (typeof window === 'undefined') return ''
  const os = (window as { __TAURI_OS_PLUGIN_INTERNALS__?: { platform?: string } }).__TAURI_OS_PLUGIN_INTERNALS__
  const found = os?.platform ?? ''
  if (!found && isNative) {
    console.error(
      'Orden cannot tell which operating system it is on: window.__TAURI_OS_PLUGIN_INTERNALS__.platform is not there, and the os plugin registered in src-tauri/src/lib.rs is what writes it.',
    )
  }
  return found
}
export const isMobile = isNative && PHONES.has(platform())
export const isDesktop = isNative && !isMobile
export const inElectron = isDesktop && 'ordenShell' in window
if (isNative) void import('../../crate/src/api')
export const asking = new Map<number, { command: string; at: number }>()
let calls = 0
export const internal: {
  routed: ((command: string, args?: Record<string, unknown>) => boolean) | null
  file: ((path: string) => string | null) | null
  flush: (() => Promise<void>) | null
  web: ((command: string, args?: Record<string, unknown>) => Promise<unknown>) | null
} = { routed: null, file: null, flush: null, web: null }
const SPACE_COMMANDS = new Set(['list_spaces', 'create_space', 'rename_space', 'delete_space'])
export async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isNative) return needPort('backend.web').invoke<T>(command, args)
  if (internal.web && command.startsWith('web_')) return internal.web(command, args) as Promise<T>
  if (internal.routed?.(command, args) || (isDesktop && SPACE_COMMANDS.has(command))) {
    return needPort('backend.internal').invoke<T>(command, args)
  }
  const call = ++calls
  asking.set(call, { command, at: performance.now() })
  try {
    const { invoke } = await import('../../crate/src/api')
    const path = typeof args?.path === 'string' ? args.path : null
    if (path !== null && command === 'write_note' && typeof args?.content === 'string') {
      const { goingOut } = await import('./pictures-out')
      return await invoke<T>(command, { ...args, content: goingOut(path, args.content) })
    }
    const answer = await invoke<T>(command, args)
    if (path === null || command !== 'read_note' || typeof answer !== 'string') return answer
    const { comingIn } = await import('./pictures-out')
    return comingIn(path, answer) as T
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
  setTitle(title: string): Promise<void>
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
  setTitle: (title: string) => {
    document.title = title
    return Promise.resolve()
  },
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
    setFullscreen: (on: boolean) => invoke<undefined>('window_fullscreen', { on }),
    isFullscreen: () => invoke<boolean>('window_is_fullscreen'),
  })
}
export async function closeWindow(): Promise<void> {
  if (isDesktop) await (await currentWindow()).close()
}
interface AssetHolder {
  url(path: string): string | null
  path(url: string): string | null
}
let holder: AssetHolder | null = null
export function showAssetsFrom(one: AssetHolder): void {
  holder = one
}
export function assetUrl(path: string): string {
  if (!isNative) return holder?.url(path) ?? assetRoute(path)
  const internals = (window as unknown as { __TAURI_INTERNALS__?: { convertFileSrc?: (p: string) => string } })
    .__TAURI_INTERNALS__
  const file = internal.file?.(path) ?? path
  return internals?.convertFileSrc?.(file) ?? file
}
const ASSET_PROTOCOL = /^(?:asset:\/\/localhost\/|https?:\/\/asset\.localhost\/)/i
export function assetPath(url: string): string | null {
  if (!isNative) return holder?.path(url) ?? assetStorePath(url)
  if (!ASSET_PROTOCOL.test(url)) return null
  try {
    return decodeURIComponent(url.replace(ASSET_PROTOCOL, '').split(/[?#]/)[0] ?? '') || null
  } catch {
    return null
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
export async function openExternal(url: string): Promise<boolean> {
  const address = openableAddress(url)
  if (address === null) return false
  if (!isNative) {
    window.open(address, '_blank', 'noopener')
    return true
  }
  if (isDesktop && !inElectron) {
    await invoke('open_address', { address })
    return true
  }
  const { openUrl } = await import('@tauri-apps/plugin-opener')
  await openUrl(address)
  return true
}
export const OWN_SCHEMES = ['orden', 'orden-todo', 'orden-chat', 'orden-track'] as const
const OWN = new RegExp(`^(?:${OWN_SCHEMES.join('|')})://`)
export const isOwnLink = (url: string): boolean => OWN.test(url)
export async function openOwn(url: string): Promise<boolean> {
  if (!isOwnLink(url)) return false
  if (!isNative) {
    window.open(url, '_blank', 'noopener')
    return true
  }
  try {
    const { openUrl } = await import('@tauri-apps/plugin-opener')
    await openUrl(url)
    return true
  } catch {
    return false
  }
}
export function whenScreenGivenBack(given: () => void): () => void {
  if (typeof document === 'undefined' || !document.fullscreenElement) return () => undefined
  const heard = () => {
    if (document.fullscreenElement) return
    stop()
    given()
  }
  const stop = () => document.removeEventListener('fullscreenchange', heard)
  document.addEventListener('fullscreenchange', heard)
  return stop
}
