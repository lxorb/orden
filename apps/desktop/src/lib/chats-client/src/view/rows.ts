import type { Message, Who } from '@orden/chats'
import { GROUP_WITHIN } from '@orden/chats/limits'
import { keepsRow } from '../fold'

export type Item<M extends Message = Message> =
  | { kind: 'day'; key: string; day: string; at: number }
  | { kind: 'new'; key: 'new'; at: number | null }
  | { kind: 'message'; key: string; message: M; head: boolean; pending: boolean }
export interface Rowing<M extends Message = Message> {
  messages: readonly M[]
  outbox: readonly M[]
  me: Who | null
  readAtOpen: number | null
  dayOf: (at: number) => string
}
export function rowsOf<M extends Message>(rowing: Rowing<M>): Item<M>[] {
  const { me, readAtOpen, dayOf } = rowing
  const items: Item<M>[] = []
  const placed = rowing.messages.filter(keepsRow)
  let lastDay: string | null = null
  let previous: M | null = null
  let lined = readAtOpen === null
  const add = (message: M, pending: boolean) => {
    const day = dayOf(message.at)
    let head = previous === null || startsGroup(previous, message)
    if (day !== lastDay) {
      items.push({ kind: 'day', key: `day:${day}`, day, at: message.at })
      lastDay = day
      head = true
    }
    if (!lined && !pending && message.author !== me && message.seq > (readAtOpen ?? 0)) {
      const day = items.at(-1)?.kind === 'day'
      if (day) items.pop()
      items.push({ kind: 'new', key: 'new', at: day ? message.at : null })
      lined = true
      head = true
    }
    items.push({ kind: 'message', key: message.id, message, head, pending })
    previous = message
  }
  for (const message of placed) add(message, false)
  for (const message of rowing.outbox) add(message, true)
  return items
}
function startsGroup(previous: Message, next: Message): boolean {
  return (
    previous.author !== next.author ||
    next.at - previous.at > GROUP_WITHIN ||
    (previous.via?.agent ?? null) !== (next.via?.agent ?? null) ||
    previous.deleted ||
    next.deleted
  )
}
