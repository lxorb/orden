import { log } from './log'
import { asRecord, parsed } from './parsed'

const RENAMED: readonly (readonly [string, string])[] = [
  ['nib:', 'orden:'],
  ['nib.', 'orden.'],
]
const GONE: readonly string[] = ['orden:language', 'orden:todos-device']
const OWED = [
  'archived-spaces',
  'chat-hush',
  'kinds',
  'look',
  'modes',
  'recovery',
  'shortcuts',
  'todo-remind',
  'week-start',
]
function byWho(text: string): unknown {
  const kept = parsed(text)
  const { owed, who } = asRecord(kept)
  if (kept === null) return {}
  return owed ?? { [typeof who === 'string' ? who : '']: kept }
}
const JOINED: Readonly<Record<string, readonly (readonly [old: string, part: string, group?: string])[]>> = {
  'orden:account-settings': [
    ['orden:settings-heard', 'heard'],
    ['orden:look-holder', 'holder', 'look'],
    ...OWED.map((group) => [`orden:${group}-owed`, 'owed', group] as const),
    ...OWED.map((group) => [`orden:${group}-owed:holder`, 'holder', group] as const),
  ],
  'orden:usage': ['install', 'days', 'queue', 'pinged'].map((part) => [`orden:usage-${part}`, part] as const),
}
const readAs: Readonly<Record<string, (text: string) => unknown>> = { holder: (who) => who, owed: byWho }
function put(storage: Storage, key: string, value: string): boolean {
  try {
    storage.setItem(key, value)
  } catch {
    return false
  }
  return storage.getItem(key) === value
}
function joined(storage: Storage, key: string): boolean {
  const record = { ...asRecord(parsed(storage.getItem(key))) }
  const there = (JOINED[key] ?? []).filter(([old]) => storage.getItem(old) !== null)
  for (const [old, part, group] of there) {
    const value = (readAs[part] ?? parsed)(storage.getItem(old) ?? '')
    record[part] = group === undefined ? value : { ...asRecord(record[part]), [group]: value }
  }
  if (there.length && !put(storage, key, JSON.stringify(record))) return false
  for (const [old] of there) storage.removeItem(old)
  return true
}
function renamedOf(key: string | null): string | null {
  const pair = key === null ? undefined : RENAMED.find(([old]) => key.startsWith(old))
  return key !== null && pair ? pair[1] + key.slice(pair[0].length) : null
}
function carried(storage: Storage, key: string, renamed: string): boolean {
  const value = storage.getItem(key)
  if (value === null || storage.getItem(renamed) !== null) return true
  return put(storage, renamed, value)
}
export function carryKeys(storage: Storage): void {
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
  for (const key of Object.keys(JOINED)) if (!joined(storage, key)) stayed.push(`what goes into ${key}`)
  if (stayed.length > 0) {
    log('warn', `orden: could not carry what was kept under the old name, so it stays there: ${stayed.join(', ')}`)
  }
  for (const key of GONE) storage.removeItem(key)
}
try {
  carryKeys(localStorage)
} catch {
  // A window told to keep no site data refuses the getter, and holds nothing to carry.
}
