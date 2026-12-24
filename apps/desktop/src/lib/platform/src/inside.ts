import { isReserved } from '@orden/markdown/note-name'
import { platform } from './tauri'

const CONTROL = 0x20
const DELETE = 0x7f
export function nameable(step: string, onDisk = false): string {
  if (/^\.{0,2}$/.test(step)) return step
  const kept = platform() === 'windows' ? step.replace(/[. ]+$/, '') : step
  return !kept || (onDisk && isReserved(kept)) ? `_${kept}` : kept
}
export function insideOnly(said: string): string | null {
  const folded = said.replace(/\\/g, '/').trim()
  if (!folded) return null
  if (folded.startsWith('/') || /^[A-Za-z]:/.test(folded)) return null
  if (holdsUnnameable(folded)) return null
  const steps = folded.split('/').filter((step) => step !== '' && step !== '.')
  if (!steps.length) return null
  if (steps.some((step) => step === '..')) return null
  if (steps.some((step) => nameable(step) !== step)) return null
  return steps.join('/')
}
const SHORT_NAME = /^([^\s.~]{0,6}~\d{1,6})(\.[^\s.]{1,3})?$/
function shortName(step: string): boolean {
  const base = SHORT_NAME.exec(step.replace(/[. ]+$/, ''))?.[1]
  return base !== undefined && base.length <= 8
}
export const namesByShortName = (path: string): boolean => path.split(/[\\/]/).some(shortName)
function holdsUnnameable(path: string): boolean {
  for (const character of path) {
    const code = character.codePointAt(0) ?? 0
    if (code < CONTROL || code === DELETE) return true
  }
  return false
}
