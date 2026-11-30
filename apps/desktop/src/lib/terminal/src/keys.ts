import type { Platform } from '../../ui-kit/src/api'
import { bothOf, keysOf, NEITHER, type Own, ownOf, typedByAltGr, wayOf } from './both'
import type { Way } from './shells.svelte'

export type Route = 'shell' | 'app' | 'ask' | Own | 'find' | 'zoom-in' | 'zoom-out' | 'zoom-reset'
export interface Keystroke {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}
const ZOOM: Readonly<Record<string, Route>> = {
  'app.zoom-in': 'zoom-in',
  'app.zoom-out': 'zoom-out',
  'app.zoom-reset': 'zoom-reset',
}
export const actingOf = (command: string | null, finds: boolean): string | null => (finds ? 'edit.find' : command)
export const appRoute = (acting: string): Route => (acting === 'edit.find' ? 'find' : (ZOOM[acting] ?? 'app'))
export const shellRoute = (event: Keystroke, platform: Platform): Route => ownOf(keysOf(event), platform) ?? 'shell'
export function routeKey(
  event: Keystroke,
  platform: Platform,
  command: string | null,
  finds: boolean,
  ways: Readonly<Record<string, Way>> = {},
  asks = false,
  mine: (id: string) => boolean = () => false,
): Route {
  const keys = keysOf(event)
  const acting = actingOf(command, finds)
  if (acting === null || NEITHER.has(acting) || typedByAltGr(keys, platform)) return shellRoute(event, platform)
  const both = bothOf(acting, keys, platform)
  if (both === null) return appRoute(acting)
  const typed = keys.alt && !keys.ctrl && !keys.meta && keys.key.length === 1
  if (asks && !both.locked && ways[acting] === undefined && (!typed || mine(acting))) return 'ask'
  return wayOf(both, ways) === 'app' ? appRoute(acting) : shellRoute(event, platform)
}
const LETTERED: Readonly<Record<string, string>> = {
  ArrowUp: 'A',
  ArrowDown: 'B',
  ArrowRight: 'C',
  ArrowLeft: 'D',
  Home: 'H',
  End: 'F',
  F1: 'P',
  F2: 'Q',
  F3: 'R',
  F4: 'S',
}
const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft', 'Home', 'End'])
const NUMBERED: Readonly<Record<string, number>> = {
  Insert: 2,
  Delete: 3,
  PageUp: 5,
  PageDown: 6,
  F5: 15,
  F6: 17,
  F7: 18,
  F8: 19,
  F9: 20,
  F10: 21,
  F11: 23,
  F12: 24,
}
export function typedBy(event: Keystroke): string | null {
  const held = 1 + (event.shiftKey ? 1 : 0) + (event.altKey ? 2 : 0) + (event.ctrlKey ? 4 : 0)
  const said = held > 1 ? `1;${String(held)}` : ''
  const lettered = LETTERED[event.key]
  if (lettered) {
    if (held > 1) return `\x1b[${said}${lettered}`
    return `${ARROWS.has(event.key) ? '\x1b[' : '\x1bO'}${lettered}`
  }
  const numbered = NUMBERED[event.key]
  if (numbered) return `\x1b[${String(numbered)}${held > 1 ? `;${String(held)}` : ''}~`
  if (shellReads(event)) return controlOf(event.key)
  if (event.key.length !== 1) return null
  return event.altKey ? `\x1b${event.key}` : event.key
}
export function imageKey(event: Keystroke, platform: Platform): boolean {
  if (event.key.toLowerCase() !== 'v' || event.shiftKey || event.metaKey) return false
  if (event.altKey && !event.ctrlKey) return platform !== 'mac'
  return event.ctrlKey && !event.altKey && platform !== 'win'
}
export function imageKeyTyped(event: Keystroke): string {
  return event.altKey ? '\x1bv' : controlOf('v')
}
const CONTROLS: Readonly<Record<string, string>> = {
  ' ': '\x00',
  '2': '\x00',
  '[': '\x1b',
  '3': '\x1b',
  '\\': '\x1c',
  '4': '\x1c',
  ']': '\x1d',
  '5': '\x1d',
  '6': '\x1e',
  '/': '\x1f',
  '7': '\x1f',
  '8': '\x7f',
}
export function shellReads(event: Keystroke): boolean {
  const bare = !event.shiftKey && !event.altKey && !event.metaKey
  return event.ctrlKey && bare && (/^[a-z]$/i.test(event.key) || event.key in CONTROLS)
}
export function controlOf(key: string): string {
  const control = CONTROLS[key]
  if (control !== undefined) return control
  return String.fromCharCode(key.toLowerCase().charCodeAt(0) - 96)
}
