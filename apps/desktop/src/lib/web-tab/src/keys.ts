import type { ExtensionsShown } from '../../crate/src/api'
import { isFunctionKey, mayBeCommand, parseCombination, PHYSICAL, type Platform } from '../../ui-kit/src/api'

interface AppKey {
  key: string
  code: string
  ctrl: boolean
  shift: boolean
  alt: boolean
  meta: boolean
}
export interface Listed {
  readonly id: string
  readonly scope: string
  readonly run?: unknown
  readonly shares?: string
}
const NAMED_CODES: Record<string, string> = { ' ': 'Space', '+': 'Equal' }
const CODES: Record<string, string> = Object.fromEntries(Object.entries(PHYSICAL).map(([code, key]) => [key, code]))
const NAMED_KEYS = new Set([
  'Tab',
  'Enter',
  'Escape',
  'Backspace',
  'Delete',
  'Insert',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'ContextMenu',
])
function codeOf(key: string): string | null {
  if (isFunctionKey(key) || NAMED_KEYS.has(key)) return key
  return NAMED_CODES[key] ?? CODES[key] ?? null
}
export function appKeyOf(text: string | null, platform: Platform): AppKey | null {
  const combination = text === null ? null : parseCombination(text, platform)
  if (!combination) return null
  const code = codeOf(combination.key)
  if (code === null) return null
  const { ctrl, shift, alt, meta, key } = combination
  if (!mayBeCommand({ key, ctrlKey: ctrl, altKey: alt, metaKey: meta })) return null
  return { key, code, ctrl, shift, alt, meta }
}
export function takenByTheApp(entry: Listed): boolean {
  return (entry.scope === 'app' && entry.run !== undefined) || entry.id.startsWith('web.')
}
const PLACES = Array.from({ length: 9 }, (_, at) => `Mod-${at + 1}`)
export function appKeys<T extends Listed>(
  entries: readonly T[],
  keyFor: (id: string) => string | null,
  offered: (entry: T) => boolean,
  letters: readonly string[],
  platform: Platform,
): (AppKey & { yields: boolean })[] {
  const seen = new Set<string>()
  const own = entries.flatMap((entry) => {
    if (!takenByTheApp(entry) || !offered(entry)) return []
    const key = keyFor(entry.id)
    const one = appKeyOf(key, platform)
    if (!one) return []
    const named = `${one.code}:${one.ctrl}:${one.shift}:${one.alt}:${one.meta}`
    if (seen.has(named)) return []
    seen.add(named)
    return [{ ...one, yields: entry.shares !== undefined && keyFor(entry.shares) === key }]
  })
  const fixed = [...letters.map((letter) => `Alt-${letter.toLowerCase()}`), ...PLACES].flatMap((chord) => {
    const one = appKeyOf(chord, platform)
    return one ? [{ ...one, yields: false }] : []
  })
  return [...own, ...fixed]
}
export function extensionKeys(list: readonly ExtensionsShown[], platform: Platform) {
  return list.flatMap(({ id, enabled, cannotRun, shortcuts }) =>
    (enabled && cannotRun === null ? shortcuts : []).flatMap(({ command, key }) => {
      const one = appKeyOf(key, platform)
      return one ? [{ ...one, extension: { id, command } }] : []
    }),
  )
}
const TABBABLE = [
  'a[href]',
  'area[href]',
  'button',
  'input',
  'select',
  'textarea',
  'iframe',
  'summary',
  '[tabindex]',
  '[contenteditable="true"]',
  '[contenteditable=""]',
].join(', ')
function follows(slot: Node, one: Node): boolean {
  return (slot.compareDocumentPosition(one) & slot.DOCUMENT_POSITION_FOLLOWING) !== 0
}
export function focusBeside(slot: HTMLElement, next: boolean): HTMLElement | null {
  const all = [...slot.ownerDocument.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (one) => one !== slot && !slot.contains(one) && one.tabIndex >= 0 && !one.closest('[inert]'),
  )
  const side = next ? all.filter((one) => follows(slot, one)) : all.filter((one) => !follows(slot, one)).reverse()
  for (const one of side) {
    one.focus({ preventScroll: true })
    if (one.ownerDocument.activeElement === one) return one
  }
  return null
}
export function cameFromAfter(slot: HTMLElement, from: EventTarget | null): boolean {
  return from !== null && 'nodeType' in from && follows(slot, from as Node)
}
