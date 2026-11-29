import type { Combination, Platform } from '../../ui-kit/src/api'
import type { Way } from './shells.svelte'

export type Own = 'copy' | 'paste' | 'select-all' | 'clear'
type Reading = 'control' | 'meta' | 'count' | 'moves' | 'pages' | 'function'
export interface Both {
  id: string
  says: string
  initial: Way
  locked: boolean
  rank: number
}
const RANKS: readonly (Reading | 'own')[] = ['control', 'own', 'pages', 'moves', 'meta', 'count', 'function']
const MOVES = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'Backspace', 'Delete'])
const PAGES = new Set(['PageUp', 'PageDown', 'Insert'])
const CONTROL = /^([a-z [\\\]/]|[2-8])$/
export const NEITHER = new Set(['app.close-window'])
export const ON_THE_TERMINAL = new Set(['edit.find', 'app.zoom-in', 'app.zoom-out', 'app.zoom-reset'])
const CONTROL_SAYS: Readonly<Record<string, string>> = {
  a: 'start of the line',
  b: 'back one letter',
  c: 'stops what runs',
  d: 'ends input, closes the shell',
  e: 'end of the line',
  f: 'forward one letter',
  g: 'cancels',
  h: 'deletes the letter behind',
  i: 'completes, as Tab does',
  j: 'runs the line, as Enter does',
  k: 'deletes to the end of the line',
  l: 'clears the screen',
  m: 'runs the line, as Enter does',
  n: 'next command in history',
  o: 'runs the line, shows the next',
  p: 'previous command in history',
  q: 'resumes output',
  r: 'searches the history',
  s: 'pauses output',
  t: 'swaps two letters',
  u: 'deletes to the start of the line',
  v: 'types the next key as it is',
  w: 'deletes the word behind',
  x: 'starts a two-key command',
  y: 'pastes what was deleted',
  z: 'sends the program to the background',
  ' ': 'sets a mark',
  '/': 'undo',
  '[': 'Escape',
  '\\': 'quits the program',
}
const META_SAYS: Readonly<Record<string, string>> = {
  b: 'back one word',
  f: 'forward one word',
  d: 'deletes the word ahead',
  t: 'swaps two words',
  u: 'upper case to the end of the word',
  l: 'lower case to the end of the word',
  c: 'capital letter for the word',
  y: 'pastes an older deletion',
  '.': 'last argument again',
}
const OWN_SAYS: Readonly<Record<Own, string>> = {
  copy: 'copies the selection',
  paste: 'pastes',
  'select-all': 'selects everything',
  clear: 'clears the screen',
}
const READING_SAYS: Readonly<Record<Reading, string>> = {
  control: 'a control character',
  meta: 'a word key of the shell',
  count: 'repeat count',
  moves: 'moves by word or line',
  pages: 'read by vim, tmux and less',
  function: 'read by mc, htop and others',
}
export function keysOf(event: {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}): Combination {
  return {
    ctrl: event.ctrlKey,
    meta: event.metaKey,
    alt: event.altKey,
    shift: event.shiftKey,
    key: event.key.length === 1 ? event.key.toLowerCase() : event.key,
  }
}
export function ownOf(keys: Combination, platform: Platform): Own | null {
  const only = (ctrl: boolean, shift: boolean, meta = false) =>
    keys.ctrl === ctrl && keys.shift === shift && keys.meta === meta && !keys.alt
  if (platform === 'mac') {
    if (!only(false, false, true)) return null
    return keys.key === 'c'
      ? 'copy'
      : keys.key === 'v'
        ? 'paste'
        : keys.key === 'a'
          ? 'select-all'
          : keys.key === 'k'
            ? 'clear'
            : null
  }
  if (only(true, true))
    return keys.key === 'c' ? 'copy' : keys.key === 'v' ? 'paste' : keys.key === 'a' ? 'select-all' : null
  if (only(false, true) && keys.key === 'Insert') return 'paste'
  if (platform === 'win' && only(true, false) && keys.key === 'v') return 'paste'
  return null
}
export function typedByAltGr(keys: Combination, platform: Platform): boolean {
  return platform !== 'mac' && keys.ctrl && keys.alt && !keys.meta && /^[^a-z0-9 ]$/.test(keys.key)
}
function readingOf(keys: Combination, platform: Platform): Reading | null {
  if (keys.meta) return null
  if (platform !== 'mac' && keys.ctrl && (keys.shift || keys.alt)) return null
  if (/^F([1-9]|1[0-2])$/.test(keys.key)) return 'function'
  if (keys.ctrl || keys.alt) {
    if (MOVES.has(keys.key)) return 'moves'
    if (PAGES.has(keys.key)) return 'pages'
  }
  if (keys.ctrl && !keys.alt && !keys.shift && CONTROL.test(keys.key)) return 'control'
  if (keys.alt && !keys.ctrl && keys.key.length === 1)
    return platform !== 'mac' && /\d/.test(keys.key) ? 'count' : 'meta'
  return null
}
function saysOf(reading: Reading, keys: Combination, platform: Platform): string {
  if (reading === 'control') return CONTROL_SAYS[keys.key] ?? READING_SAYS.control
  if (reading === 'meta') return platform === 'mac' ? 'types a character' : (META_SAYS[keys.key] ?? READING_SAYS.meta)
  return READING_SAYS[reading]
}
export function bothOf(id: string, keys: Combination, platform: Platform): Both | null {
  if (NEITHER.has(id) || typedByAltGr(keys, platform)) return null
  const own = ownOf(keys, platform)
  const reading = own ? null : readingOf(keys, platform)
  if (!own && !reading) return null
  const locked = reading === 'control' && keys.key === 'c'
  const initial: Way =
    locked || own
      ? 'shell'
      : ON_THE_TERMINAL.has(id)
        ? 'app'
        : reading === 'control' || reading === 'meta' || reading === 'moves'
          ? 'shell'
          : 'app'
  return {
    id,
    says: own ? OWN_SAYS[own] : saysOf(reading ?? 'control', keys, platform),
    initial,
    locked,
    rank: RANKS.indexOf(own ? 'own' : (reading ?? 'control')),
  }
}
export function wayOf(both: Both, ways: Readonly<Record<string, Way>>): Way {
  return both.locked ? 'shell' : (ways[both.id] ?? both.initial)
}
