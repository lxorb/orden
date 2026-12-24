import { isString, joinPath, Kept, recordOf, within, withOrWithout } from '../../platform/src/api'
import { idHere } from './server'

export const OWN_POINTERS = 'orden:chat-own-pointers'
export class OwnPointers {
  private readonly kept: Kept<Record<string, string>>
  constructor(account: string) {
    this.kept = new Kept(`${OWN_POINTERS}:${account}`, (saved) => recordOf(saved, isString))
  }
  of(chat: string): string | null {
    return this.kept.value[chat] ?? null
  }
  all(): [string, string][] {
    return Object.entries(this.kept.value)
  }
  keep(chat: string, path: string | null): void {
    if (this.of(chat) !== path) this.kept.change((held) => withOrWithout(held, chat, path))
  }
  moved(from: string, to: string): void {
    for (const [chat, path] of this.all()) {
      const inside = within(from, path)
      if (inside !== null) this.keep(chat, inside ? joinPath(to, inside) : to)
    }
  }
}
const known = new Map<string, OwnPointers>()
export function ownPointersOf(account: string): OwnPointers {
  const own = known.get(account) ?? new OwnPointers(account)
  known.set(account, own)
  return own
}
export function ownPointersHere(): OwnPointers | null {
  const id = idHere()
  return id === null ? null : ownPointersOf(id)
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
