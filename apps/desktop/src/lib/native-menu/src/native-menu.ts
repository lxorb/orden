import { tapOf } from '../../double-tap/src/api'
import {
  matchesCombination,
  PHYSICAL,
  parseCombination,
  DIVIDER,
  isFunctionKey,
  isSubmenu,
  mayBeCommand,
  type MenuGroup,
  type MenuAction,
  type MenuRow,
} from '../../ui-kit/src/api'
import { ran } from '../../usage/src/api'

type SystemItem =
  | 'About'
  | 'Services'
  | 'Hide'
  | 'HideOthers'
  | 'ShowAll'
  | 'Quit'
  | 'Cut'
  | 'Copy'
  | 'Paste'
  | 'Minimize'
  | 'Maximize'
  | 'BringAllToFront'
export type StandIn = 'undo' | 'redo' | 'selectAll'
export interface NativeItem {
  kind: 'item'
  id: string
  text: string
  accelerator: string | null
  enabled: boolean
  checked?: boolean
  key: string | null
  anywhere: boolean
  standIn?: StandIn
}
export interface NativeSubmenu {
  kind: 'submenu'
  id: string
  text: string
  enabled: boolean
  items: NativeEntry[]
}
interface NativeSystem {
  kind: 'system'
  id: string
  item: SystemItem
  text: string
}
interface NativeRule {
  kind: 'rule'
  id: string
}
export type NativeEntry = NativeItem | NativeSubmenu | NativeSystem | NativeRule
export interface MenuBarSources {
  prefix: string
  groups: MenuGroup[]
  settings: MenuAction
  windowRows: MenuAction[]
  keyFor(command: string): string | null
  isWindowCommand(command: string): boolean
}
export interface MenuBar {
  entries: NativeEntry[]
  runs: Map<string, () => void>
}
const SYSTEM_COMMANDS: Record<string, SystemItem> = {
  'fixed.cut': 'Cut',
  'fixed.copy': 'Copy',
  'fixed.paste': 'Paste',
}
const STAND_INS: Record<string, StandIn> = {
  'edit.undo': 'undo',
  'edit.redo': 'redo',
  'edit.select-all': 'selectAll',
}
const SYSTEM_ACCELERATORS = ['Cmd+Q', 'Cmd+H', 'Cmd+Alt+H', 'Cmd+M', 'Cmd+X', 'Cmd+C', 'Cmd+V']
const PLAIN_KEYS = new Set(['Enter', 'Tab', 'Backspace', 'Delete', 'Escape', 'Home', 'End', 'PageUp', 'PageDown'])
const NAMED_KEYS: Record<string, string> = {
  ' ': 'Space',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
}
const PUNCTUATION = new Set(['-', '=', '[', ']', '\\', ';', "'", ',', '.', '/', '`'])
function acceleratorKey(key: string): string | null {
  if (/^[a-z]$/.test(key)) return key.toUpperCase()
  if (/^\d$/.test(key) || PUNCTUATION.has(key) || PLAIN_KEYS.has(key) || isFunctionKey(key)) return key
  return NAMED_KEYS[key] ?? null
}
export function toAccelerator(key: string): string | null {
  const combination = parseCombination(key, 'mac')
  if (!combination) return null
  const named = acceleratorKey(combination.key)
  if (!named) return null
  if (!mayBeCommand({ key: named, ctrlKey: combination.ctrl, altKey: combination.alt, metaKey: combination.meta }))
    return null
  const { meta, ctrl, alt, shift } = combination
  return [meta && 'Cmd', ctrl && 'Ctrl', alt && 'Alt', shift && 'Shift', named].filter(Boolean).join('+')
}
const LET_PASS_WITHIN = 1000
export interface Keypress {
  key: string
  code?: string | undefined
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}
export interface SeenKey {
  event: Keypress & { defaultPrevented: boolean }
  at: number
}
export type KeyboardAt = 'note' | 'page' | 'away'
export function keyRuns(anywhere: boolean, at: KeyboardAt): boolean {
  return anywhere || at === 'note'
}
export function keystrokeOf(text: string): (Keypress & { code: string }) | null {
  const combination = parseCombination(text, 'mac')
  if (!combination) return null
  const { key } = combination
  const code = Object.keys(PHYSICAL).find((one) => PHYSICAL[one] === key) ?? (key === ' ' ? 'Space' : key)
  return {
    key,
    code,
    ctrlKey: combination.ctrl,
    metaKey: combination.meta,
    altKey: combination.alt,
    shiftKey: combination.shift,
  }
}
function seenNow(key: string, seen: SeenKey | null, now: number): seen is SeenKey {
  return !!seen && now - seen.at <= LET_PASS_WITHIN && matchesCombination(key, seen.event, 'mac')
}
export function letPass(key: string, seen: SeenKey | null, now: number): boolean {
  return seenNow(key, seen, now) && !seen.event.defaultPrevented
}
export type StandInWay = 'done' | 'native' | 'keystroke'
export function standInWay(key: string | null, seen: SeenKey | null, now: number, away: boolean): StandInWay {
  if (key && seenNow(key, seen, now)) return seen.event.defaultPrevented ? 'done' : 'native'
  return key && !away ? 'keystroke' : 'native'
}
const SMALL = new Set(
  'a an the and but for nor or so yet as at by from in into of off on onto out per to up via with'.split(' '),
)
export function titled(text: string): string {
  const words = text.split(' ')
  return words
    .map((word, index) => {
      const edge = index === 0 || index === words.length - 1
      return word
        .split('-')
        .map((part) => {
          if (!/^[a-z]+$/.test(part)) return part
          if (!edge && SMALL.has(part)) return part
          return part.charAt(0).toUpperCase() + part.slice(1)
        })
        .join('-')
    })
    .join(' ')
}
function tidy(rows: MenuRow[]): MenuRow[] {
  const out: MenuRow[] = []
  for (const row of rows) {
    if (row === DIVIDER && (out.length === 0 || out.at(-1) === DIVIDER)) continue
    out.push(row)
  }
  while (out.at(-1) === DIVIDER) out.pop()
  return out
}
function claimer(): (accelerator: string | null) => string | null {
  const taken = new Set(SYSTEM_ACCELERATORS)
  return (accelerator) => {
    if (!accelerator || taken.has(accelerator)) return null
    taken.add(accelerator)
    return accelerator
  }
}
export function chordFor(keyFor: (command: string) => string | null, command: string): string | null {
  const key = keyFor(command)
  if (!key || !tapOf(key, 'mac')) return key
  const second = keyFor(`${command}.alt`)
  return second && !tapOf(second, 'mac') ? second : null
}
export function describeMenuBar(sources: MenuBarSources): MenuBar {
  const runs = new Map<string, () => void>()
  const claim = claimer()
  const named = (id: string) => sources.prefix + id
  const system = (id: string, item: SystemItem, text: string): NativeSystem => ({
    kind: 'system',
    id: named(id),
    item,
    text,
  })
  const rule = (id: string): NativeRule => ({ kind: 'rule', id: named(id) })
  const submenu = (id: string, label: string, items: NativeEntry[], enabled = true): NativeSubmenu => ({
    kind: 'submenu',
    id: named(id),
    text: titled(label),
    enabled,
    items,
  })
  const item = (row: MenuAction, at: string): NativeItem => {
    const id = named(at)
    const key = row.command ? chordFor((one) => sources.keyFor(one), row.command) : null
    const accelerator = claim(key ? toAccelerator(key) : null)
    const standIn = row.command ? STAND_INS[row.command] : undefined
    runs.set(id, () => {
      ran(row.command, 'menu')
      row.run()
    })
    return {
      kind: 'item',
      id,
      text: titled(row.label) + (row.asks ? '…' : ''),
      accelerator,
      enabled: standIn !== undefined || !row.disabled,
      ...(row.checked === undefined ? {} : { checked: row.checked }),
      key: accelerator ? key : null,
      anywhere: standIn !== undefined || !row.command || sources.isWindowCommand(row.command),
      ...(standIn ? { standIn } : {}),
    }
  }
  const entries = (rows: MenuRow[], parent: string): NativeEntry[] =>
    tidy(rows).map((row, index): NativeEntry => {
      if (row === DIVIDER) return rule(`${parent}.${index}`)
      const id = `${parent}.${row.label}`
      if (isSubmenu(row)) return submenu(id, row.label, entries(row.rows, id), !row.disabled)
      const its = row.command ? SYSTEM_COMMANDS[row.command] : undefined
      return its ? system(id, its, titled(row.label)) : item(row, id)
    })
  const app = submenu('orden', 'Orden', [
    system('orden.about', 'About', 'About Orden'),
    rule('orden.rule-1'),
    item({ ...sources.settings, asks: true }, 'orden.settings'),
    rule('orden.rule-2'),
    system('orden.services', 'Services', 'Services'),
    rule('orden.rule-3'),
    system('orden.hide', 'Hide', 'Hide Orden'),
    system('orden.hide-others', 'HideOthers', 'Hide Others'),
    system('orden.show-all', 'ShowAll', 'Show All'),
    rule('orden.rule-4'),
    system('orden.quit', 'Quit', 'Quit Orden'),
  ])
  const window = submenu('window', 'Window', [
    system('window.minimize', 'Minimize', 'Minimize'),
    system('window.zoom', 'Maximize', 'Zoom'),
    rule('window.rule-1'),
    ...sources.windowRows.map((row) => item(row, `window.${row.label}`)),
    rule('window.rule-2'),
    system('window.front', 'BringAllToFront', 'Bring All to Front'),
  ])
  const own = sources.groups.flatMap(({ id, label, rows }) => {
    const menu = submenu(id, label, entries(rows, id))
    return id === 'help' ? [window, menu] : [menu]
  })
  return { entries: [app, ...own], runs }
}
interface Change {
  id: string
  enabled?: boolean
  checked?: boolean
  accelerator?: string | null
}
export function flatten(entries: NativeEntry[]): NativeEntry[] {
  return entries.flatMap((one) => (one.kind === 'submenu' ? [one, ...flatten(one.items)] : [one]))
}
function shapeOf(entry: NativeEntry): string {
  if (entry.kind === 'item') return `${entry.id} ${entry.checked === undefined ? 'item' : 'check'} ${entry.text}`
  return `${entry.id} ${entry.kind}`
}
function changeOf(previous: NativeEntry, next: NativeEntry): Change | null {
  const change: Change = { id: next.id }
  if (previous.kind === 'item' && next.kind === 'item') {
    if (previous.enabled !== next.enabled) change.enabled = next.enabled
    if (previous.checked !== next.checked && next.checked !== undefined) {
      change.checked = next.checked
    }
    if (previous.accelerator !== next.accelerator) change.accelerator = next.accelerator
  }
  if (previous.kind === 'submenu' && next.kind === 'submenu' && previous.enabled !== next.enabled) {
    change.enabled = next.enabled
  }
  return Object.keys(change).length > 1 ? change : null
}
export interface Plan {
  changes: Change[]
  refill: NativeSubmenu[]
}
export function changesBetween(before: NativeEntry[], after: NativeEntry[]): Plan | null {
  const plan: Plan = { changes: [], refill: [] }
  const walk = (was: NativeEntry[], now: NativeEntry[], parent: NativeSubmenu | null): boolean => {
    const same = was.length === now.length && now.every((next, index) => shapeOf(was[index] ?? next) === shapeOf(next))
    if (!same) {
      if (parent) plan.refill.push(parent)
      return parent !== null
    }
    for (const [index, next] of now.entries()) {
      const previous = was[index] ?? next
      const change = changeOf(previous, next)
      if (change) plan.changes.push(change)
      if (previous.kind === 'submenu' && next.kind === 'submenu' && !walk(previous.items, next.items, next)) {
        return false
      }
    }
    return true
  }
  return walk(before, after, null) ? plan : null
}
