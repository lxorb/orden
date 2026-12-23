import { account } from '../../accounts/src/api'
import { isString, joinPath, Kept, recordOf, within, withOrWithout } from '../../platform/src/api'

const KEY = 'orden:chat-own-pointers'
let current: string | null = null
export function startedFor(id: string): void {
  current = id
}
function who(): string | null {
  return current ?? account.user?.id ?? account.guest?.id ?? null
}
const own = new Map<string, Kept<Record<string, string>>>()
function owned(): Kept<Record<string, string>> | null {
  const id = who()
  if (!id) return null
  const kept = own.get(id) ?? new Kept(`${KEY}:${id}`, (saved) => recordOf(saved, isString))
  own.set(id, kept)
  return kept
}
export function ownPointer(chat: string): string | null {
  return owned()?.value[chat] ?? null
}
export function ownPointers(): [string, string][] {
  return Object.entries(owned()?.value ?? {})
}
export function keepOwnPointer(chat: string, path: string | null): void {
  if (ownPointer(chat) !== path) owned()?.change((held) => withOrWithout(held, chat, path))
}
export function ownMoved(from: string, to: string): void {
  for (const [chat, path] of ownPointers()) {
    const inside = within(from, path)
    if (inside !== null) keepOwnPointer(chat, inside ? joinPath(to, inside) : to)
  }
}
const moves = new Map<string, string>()
export function movedHere(chat: string, space: string): void {
  moves.set(chat, space)
}
export function lastMoved(chat: string): string | null {
  return moves.get(chat) ?? null
}
export function forgetMoves(): void {
  moves.clear()
}
