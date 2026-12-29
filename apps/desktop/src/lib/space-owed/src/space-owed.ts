import { account, api, type By, turnedDown } from '../../accounts/src/api'
import {
  amend,
  asRecord,
  forget,
  isRecord,
  isString,
  keepTogether,
  type KeyFor,
  log,
  recordOf,
  stored,
  type StoredKey,
  storedKeys,
  storedText,
  stringList,
} from '../../platform/src/api'

export const holder = (): string | null => account.who
interface Icon {
  icon: string | null
  tint: string | null
}
export interface Owed {
  chat: true
  end: 'delete' | 'leave'
  icon: Icon
  name: string
  order: string[]
}
type Kind = keyof Owed
type Sent = Exclude<Kind, 'chat'>
const text = (value: unknown) => value === null || isString(value)
const VALID: { [K in Kind]: (value: unknown) => value is Owed[K] } = {
  chat: (value) => value === true,
  end: (value) => value === 'delete' || value === 'leave',
  icon: (value): value is Icon => isRecord(value) && text(value.icon) && text(value.tint),
  name: isString,
  order: (value): value is string[] => stringList(value) !== null,
}
const rowOf = (who: string, kind: Kind, id = ''): KeyFor<'orden:owed'> => `orden:owed:${who} ${kind} ${id}`
export function owed<K extends Kind>(who: string, kind: K): Record<string, Owed[K]> {
  const rows = rowOf(who, kind)
  const mine = storedKeys().filter((key) => key.startsWith(rows))
  return recordOf(Object.fromEntries(mine.map((key) => [key.slice(rows.length), stored(key)])), VALID[kind])
}
export const owe = <K extends Kind>(who: string, kind: K, id: string, value: Owed[K]): boolean =>
  amend(rowOf(who, kind, id), () => value)
export function paid<K extends Kind>(who: string, kind: K, id: string, value: Owed[K]): void {
  const row = rowOf(who, kind, id)
  if (storedText(row) === JSON.stringify(value)) forget(row)
}
const FORMER: readonly (readonly [StoredKey, Kind])[] = [
  ['orden:chat-ends', 'chat'],
  ['orden:space-ends', 'end'],
  ['orden:space-icons-owed', 'icon'],
  ['orden:space-names-owed', 'name'],
  ['orden:space-order-owed', 'order'],
]
function carried(key: StoredKey, kind: Kind): void {
  const rows = Object.entries(asRecord(stored(key))).flatMap(([who, left]) =>
    Object.entries(asRecord(left)).map(([id, value]) => [rowOf(who, kind, id), JSON.stringify(value)] as const),
  )
  try {
    keepTogether(new Map<StoredKey, string | null>([...rows, [key, null]]))
  } catch (error) {
    log('warn', `owed: ${key} is carried at the next start: ${String(error)}`)
  }
}
for (const [key, kind] of FORMER) if (storedText(key) !== null) carried(key, kind)
export async function settled(asking: Promise<unknown>): Promise<boolean> {
  return await asking.then(() => true, turnedDown)
}
function keeps(said: unknown, { icon, tint }: Icon): boolean {
  const space = isRecord(said) && isRecord(said.space) ? said.space : null
  if (!space || !Object.hasOwn(space, 'icon')) return true
  return space.icon === icon && (icon === null || (space.tint ?? null) === tint)
}
const refusedIcons = new Map<string, string>()
const refused = (who: string, kind: Kind, id: string, value: unknown) =>
  refusedIcons.get(rowOf(who, kind, id)) === JSON.stringify(value)
const TELLS: { [K in Sent]: (token: By, id: string, value: Owed[K], who: string) => Promise<boolean> } = {
  end: async (token, id, how, who) => {
    const over = await settled(how === 'leave' ? api.leaveSpace(token, id) : api.deleteSpace(token, id))
    if (over && holder() === who) account.spaceEnded(id)
    return over
  },
  icon: async (token, id, value, who) => {
    const kept = await api.setSpaceIcon(token, id, value.icon, value.tint).then(
      (said: unknown) => keeps(said, value),
      (error: unknown) => (turnedDown(error) ? false : null),
    )
    if (kept === false) refusedIcons.set(rowOf(who, 'icon', id), JSON.stringify(value))
    return kept === true
  },
  name: (token, id, name) => settled(api.renameSpace(token, id, name)),
  order: (token, _all, order) => settled(api.reorderSpaces(token, order)),
}
async function tell<K extends Sent>(token: By, who: string, kind: K, id: string, value: Owed[K]): Promise<void> {
  if (await TELLS[kind](token, id, value, who)) paid(who, kind, id, value)
}
export async function send<K extends Sent>(token: By, who: string, kind: K, id: string, value: Owed[K]) {
  owe(who, kind, id, value)
  await tell(token, who, kind, id, value)
}
export async function settle(token: By, who: string, kind: Sent, only?: string): Promise<Set<string>> {
  const ids = Object.keys(owed(who, kind)).filter((id) => only === undefined || id === only)
  for (const id of ids) {
    const value = owed(who, kind)[id]
    if (value !== undefined && !refused(who, kind, id, value)) await tell(token, who, kind, id, value)
  }
  return new Set(ids)
}
export function spacesOwe(): boolean {
  const who = holder()
  if (who === null) return false
  const waits = (kind: Kind) => Object.entries(owed(who, kind)).some(([id, value]) => !refused(who, kind, id, value))
  return waits('end') || waits('name') || waits('order') || waits('icon')
}
