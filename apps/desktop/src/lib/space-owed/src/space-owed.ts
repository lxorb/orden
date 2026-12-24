import { account, api, type By, turnedDown } from '../../accounts/src/api'
import { isRecord, amend, recordOf, stored, type StoredKey, without, withOrWithout } from '../../platform/src/api'

const MOST = 200
export const holder = (): string | null => account.who
type Ending = 'delete' | 'leave'
interface Icon {
  icon: string | null
  tint: string | null
}
export class Shelf<T> {
  constructor(
    private readonly key: StoredKey,
    private readonly valid: (value: unknown) => value is T,
  ) {}
  of(accountId: string, saved = stored(this.key)): Record<string, T> {
    return recordOf(isRecord(saved) ? saved[accountId] : null, this.valid)
  }
  private change(accountId: string, make: (owed: Record<string, T>) => Record<string, T>) {
    amend(this.key, (was) => {
      const saved = was()
      const owed = Object.entries(make(this.of(accountId, saved))).slice(-MOST)
      return withOrWithout(isRecord(saved) ? saved : {}, accountId, owed.length ? Object.fromEntries(owed) : null)
    })
  }
  put(accountId: string, spaceId: string, value: T) {
    this.change(accountId, (owed) => ({ ...without(owed, spaceId), [spaceId]: value }))
  }
  paid(accountId: string, spaceId: string, value: T) {
    if (JSON.stringify(this.of(accountId)[spaceId]) !== JSON.stringify(value)) return
    this.change(accountId, (owed) => without(owed, spaceId))
  }
}
const ends = new Shelf<Ending>('orden:space-ends', (value): value is Ending => value === 'delete' || value === 'leave')
const icons = new Shelf<Icon>(
  'orden:space-icons-owed',
  (value): value is Icon =>
    isRecord(value) &&
    (value.icon === null || typeof value.icon === 'string') &&
    (value.tint === null || typeof value.tint === 'string'),
)
const names = new Shelf<string>('orden:space-names-owed', (value): value is string => typeof value === 'string')
const orders = new Shelf<string[]>(
  'orden:space-order-owed',
  (value): value is string[] => Array.isArray(value) && value.every((one) => typeof one === 'string'),
)
const ORDER = 'order'
export async function settled(asking: Promise<unknown>): Promise<boolean> {
  return await asking.then(() => true, turnedDown)
}
async function told(token: By, accountId: string, spaceId: string, how: Ending) {
  const asking = how === 'leave' ? api.leaveSpace(token, spaceId) : api.deleteSpace(token, spaceId)
  if (!(await settled(asking))) return
  if (holder() === accountId) account.spaceEnded(spaceId)
  ends.paid(accountId, spaceId, how)
}
export function endsOwed(accountId: string): Set<string> {
  return new Set(Object.keys(ends.of(accountId)))
}
export function oweEnd(accountId: string, spaceId: string, how: Ending): void {
  ends.put(accountId, spaceId, how)
}
export async function endSpace(token: By, accountId: string, spaceId: string, how: Ending): Promise<void> {
  oweEnd(accountId, spaceId, how)
  await told(token, accountId, spaceId, how)
}
export async function settleEnds(token: By, accountId: string): Promise<void> {
  for (const [spaceId, how] of Object.entries(ends.of(accountId))) {
    await told(token, accountId, spaceId, how)
  }
}
export function iconOwed(accountId: string, spaceId: string): Icon | null {
  return icons.of(accountId)[spaceId] ?? null
}
function keeps(said: unknown, icon: Icon): boolean {
  const space = isRecord(said) && isRecord(said.space) ? said.space : null
  if (!space || !Object.hasOwn(space, 'icon')) return true
  return space.icon === icon.icon && (icon.icon === null || (space.tint ?? null) === icon.tint)
}
const refusedIcons = new Map<string, string>()
const slot = (accountId: string, spaceId: string) => JSON.stringify([accountId, spaceId])
export async function sendIcon(token: By, accountId: string, spaceId: string, icon: Icon): Promise<void> {
  icons.put(accountId, spaceId, icon)
  const answer = await api.setSpaceIcon(token, spaceId, icon.icon, icon.tint).then(
    (said: unknown) => (keeps(said, icon) ? 'kept' : 'refused'),
    (error: unknown) => (turnedDown(error) ? 'refused' : 'unheard'),
  )
  if (answer === 'kept') icons.paid(accountId, spaceId, icon)
  if (answer === 'refused') refusedIcons.set(slot(accountId, spaceId), JSON.stringify(icon))
}
const iconRefused = (accountId: string, spaceId: string, icon: Icon) =>
  refusedIcons.get(slot(accountId, spaceId)) === JSON.stringify(icon)
export async function iconSent(token: By, accountId: string, spaceId: string): Promise<boolean> {
  const owed = iconOwed(accountId, spaceId)
  if (!owed) return false
  if (!iconRefused(accountId, spaceId, owed)) await sendIcon(token, accountId, spaceId, owed)
  return true
}
export function spacesOwe(): boolean {
  const who = holder()
  if (who === null) return false
  if ([ends, names, orders].some((shelf) => Object.keys(shelf.of(who)).length)) return true
  return Object.entries(icons.of(who)).some(([spaceId, icon]) => !iconRefused(who, spaceId, icon))
}
export async function sendName(token: By, accountId: string, spaceId: string, name: string): Promise<void> {
  names.put(accountId, spaceId, name)
  if (await settled(api.renameSpace(token, spaceId, name))) names.paid(accountId, spaceId, name)
}
export async function settleNames(token: By, accountId: string): Promise<void> {
  for (const [spaceId, name] of Object.entries(names.of(accountId))) {
    await sendName(token, accountId, spaceId, name)
  }
}
export async function sendOrder(token: By, accountId: string, order: string[]): Promise<void> {
  orders.put(accountId, ORDER, order)
  if (await settled(api.reorderSpaces(token, order))) orders.paid(accountId, ORDER, order)
}
export async function orderSent(token: By, accountId: string): Promise<boolean> {
  const owed = orders.of(accountId)[ORDER]
  if (!owed) return false
  await sendOrder(token, accountId, owed)
  return true
}
