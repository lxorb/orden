import { type Keys, storage as kept } from '../../storage/src/api'
import { log } from './log'

const RENAMED: readonly (readonly [string, string])[] = [
  ['nib:', 'orden:'],
  ['nib.', 'orden.'],
  ['orden:mirrors', 'orden:left-record'],
]
const GONE: readonly string[] = [
  'orden:device',
  'orden:setup-heard',
  'orden:sync-log',
  'orden:sync-version',
  'orden:todos-device',
  'orden:toolbar',
  'orden:toolbar-owed',
  'orden:protected-base',
  'orden:protected-stirred',
]
function renamedOf(key: string | null): string | null {
  const pair = key === null ? undefined : RENAMED.find(([old]) => key.startsWith(old))
  return key !== null && pair ? pair[1] + key.slice(pair[0].length) : null
}
function carried(storage: Keys, key: string, renamed: string): boolean {
  const value = storage.getItem(key)
  if (value === null || storage.getItem(renamed) !== null) return true
  try {
    storage.setItem(renamed, value)
  } catch {
    return false
  }
  return storage.getItem(renamed) === value
}
export function carryKeys(storage: Keys): void {
  const old: string[] = []
  for (let at = 0; at < storage.length; at++) {
    const key = storage.key(at)
    if (key !== null && renamedOf(key) !== null) old.push(key)
  }
  const stayed: string[] = []
  for (const key of old) {
    const renamed = renamedOf(key)
    if (renamed === null) continue
    if (carried(storage, key, renamed)) storage.removeItem(key)
    else stayed.push(key)
  }
  if (stayed.length > 0) {
    log('warn', `orden: could not carry what was kept under the old name, so it stays there: ${stayed.join(', ')}`)
  }
  for (const key of GONE) storage.removeItem(key)
}
try {
  carryKeys(kept)
} catch {
  // A window told to keep no site data refuses the getter, and holds nothing to carry.
}
