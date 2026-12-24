import { isReserved } from '@orden/markdown/note-name'
import { filesOnDisk, within } from './space-paths'
import { platform } from './tauri'

const CONTROL = 0x20
const DELETE = 0x7f
const onThisDisk = (step: string): string => (platform() === 'windows' ? step.replace(/[. ]+$/, '') : step)
export function nameOnDisk(step: string): string {
  if (/^\.{0,2}$/.test(step)) return step
  const kept = onThisDisk(step)
  return isReserved(kept) || !kept ? `_${kept}` : kept
}
export function insideOnly(said: string, root: string): string | null {
  const folded = said.replace(/\\/g, '/').trim()
  if (!folded) return null
  if (folded.startsWith('/') || /^[A-Za-z]:/.test(folded)) return null
  if (holdsUnnameable(folded)) return null
  const steps = folded.split('/').filter((step) => step !== '' && step !== '.')
  if (!steps.length) return null
  if (steps.some((step) => step === '..')) return null
  if (filesOnDisk(root) && steps.some((step) => onThisDisk(step) !== step)) return null
  return steps.join('/')
}
export function withinSpace(root: string, path: string): string | null {
  const rest = root ? within(root, path) : null
  return rest ? insideOnly(rest, root) : null
}
const SHORT_NAME = /^([^\s.~]{0,6}~\d{1,6})(\.[^\s.]{1,3})?$/
function shortName(step: string): boolean {
  const base = SHORT_NAME.exec(step.replace(/[. ]+$/, ''))?.[1]
  return base !== undefined && base.length <= 8
}
export const namesByShortName = (path: string): boolean => path.split(/[\\/]/).some(shortName)
export const shortNamedIn = (root: string, inside: string) => filesOnDisk(root) && namesByShortName(inside)
function holdsUnnameable(path: string): boolean {
  for (const character of path) {
    const code = character.codePointAt(0) ?? 0
    if (code < CONTROL || code === DELETE) return true
  }
  return false
}
