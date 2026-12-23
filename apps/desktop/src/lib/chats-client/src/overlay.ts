import { apply, chatState, type Event, type Kept, type Message, type Who } from '@orden/chats'
import type { Refusal } from '@orden/chats/wire'
import type { Shown } from './shapes'
import type { OutboxRow } from './cache'
import { everything, type Seen } from '@orden/chats/hidden'

export type Filter = (message: Message) => boolean
function aboutOf(event: Event): string[] {
  if (event.kind === 'post') return [event.message]
  if (event.kind === 'schedule' || event.kind === 'meta') return []
  return [event.target]
}
export function overlay(
  placed: readonly Kept[],
  outbox: readonly OutboxRow[],
  me: Who,
  filter: Filter,
  seen: Seen = everything,
): { messages: Shown[]; pending: Shown[] } {
  const state = chatState(placed)
  const ids = [...state.rows.keys()]
  const sending = new Set<string>()
  const refusals = new Map<string, Refusal>()
  let seq = Number.MAX_SAFE_INTEGER - outbox.length - 1
  for (const row of outbox) {
    seq += 1
    const said = row.refused && row.event.kind === 'schedule' ? row.event.post : row.event
    for (const id of aboutOf(said)) {
      if (row.refused) {
        if (!refusals.has(id)) refusals.set(id, row.refused)
      } else sending.add(id)
    }
    if (row.refused && said.kind !== 'post') continue
    apply(state, { ...said, seq, at: row.madeAt, author: me })
  }
  const shown = (message: Message): Shown => ({
    ...message,
    sending: sending.has(message.id),
    refused: refusals.get(message.id) ?? null,
  })
  const drawn = [...state.rows.values()].map((one) => one.message)
  return {
    messages: drawn
      .slice(0, ids.length)
      .filter(filter)
      .flatMap((message) => seen(message) ?? [])
      .map(shown),
    pending: drawn
      .slice(ids.length)
      .filter((message) => filter(message) && !message.deleted)
      .map((message) => shown({ ...message, seq: Number.MAX_SAFE_INTEGER })),
  }
}
