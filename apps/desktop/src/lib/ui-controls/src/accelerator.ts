import { CODES, isFunctionKey, parseCombination, type Platform } from '../../ui-kit/src/api'

const NAMED = new Set(
  'Escape Enter Tab Backspace Delete Insert Pause ScrollLock PrintScreen Home End PageUp PageDown ArrowUp ArrowDown ArrowLeft ArrowRight'.split(
    ' ',
  ),
)
export function accelerator(written: string | null, platform: Platform): string | null {
  const combination = parseCombination(written ?? '', platform)
  if (!combination) return null
  if (combination.meta && platform !== 'mac') return null
  const key = combination.key
  const chord = combination.ctrl || combination.meta || combination.alt
  if (!chord && !isFunctionKey(key)) return null
  const named = /^[a-z]$/.test(key) ? key.toUpperCase() : isFunctionKey(key) || NAMED.has(key) ? key : CODES[key]
  if (named === undefined) return null
  const { ctrl, meta, alt, shift } = combination
  return [ctrl && 'Control', meta && 'Super', alt && 'Alt', shift && 'Shift', named].filter(Boolean).join('+')
}
