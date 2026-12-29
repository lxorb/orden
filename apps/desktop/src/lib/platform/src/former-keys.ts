import { type Keys, storage as kept } from '../../storage/src/api'
import { log } from './log'

const FORMER = 'orden:mirrors'
const GONE: readonly string[] = [
  'orden:device',
  'orden:former-left-told',
  'orden:guest-was',
  'orden:home-carried',
  'orden:input-at',
  'orden:keys-moved',
  'orden:renamed',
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
  return key?.startsWith(FORMER) ? `orden:left-record${key.slice(FORMER.length)}` : null
}
const MOVED = 'orden:former-keys-left'
function carried(storage: Keys, key: string, renamed: string): boolean {
  const value = storage.getItem(key)
  if (value === null) return true
  try {
    storage.setItem(MOVED, '')
    if (storage.getItem(renamed) === null) storage.setItem(renamed, value)
  } catch {
    return false
  }
  return storage.getItem(renamed) !== null
}
const formerIn = (storage: Keys) =>
  Array.from({ length: storage.length }, (_, at) => storage.key(at) ?? '').filter((key) => renamedOf(key) !== null)
export async function formerKeysGone(start: () => Promise<string | null>, storage: Keys = kept): Promise<boolean> {
  const now = await start()
  const moved = storage.getItem(MOVED)
  if (now === null || formerIn(storage).length) return false
  if (moved === '') storage.setItem(MOVED, now)
  return moved === null || (moved !== '' && moved !== now)
}
export function carryKeys(storage: Keys): void {
  const stayed: string[] = []
  for (const key of formerIn(storage)) {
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
