import { apply, chatState, type Kept, type Logged, type Message } from '@orden/chats'

export interface Rows {
  messages(ids: readonly string[]): Promise<Kept[]>
  replies(parent: string): Promise<Kept[]>
}
export interface Folded {
  kept: Map<string, Kept>
  gone: Set<string>
  seq: number
}
export function keepsRow(message: Message): boolean {
  return !message.deleted || message.replies > 0
}
export async function foldAll(events: readonly Logged[], rows: Rows, since: number): Promise<Folded> {
  const fresh = events.filter((one) => one.seq > since)
  const parents = new Map(fresh.flatMap((one) => (one.kind === 'post' ? [[one.message, one.parent] as const] : [])))
  const targets = fresh.flatMap((one) => ('target' in one ? [one.target] : []))
  const about = await rows.messages([...new Set([...parents.keys(), ...targets])])
  for (const { message } of about) parents.set(message.id, message.parent)
  const named = (ids: Iterable<string>) => [...new Set([...ids].flatMap((id) => parents.get(id) ?? []))]
  const deleted = fresh.flatMap((one) => (one.kind === 'delete' ? [one.target] : []))
  const replies = await Promise.all(named(deleted).map((parent) => rows.replies(parent)))
  const above = await rows.messages(named(parents.keys()))
  const state = chatState([...replies.flat(), ...above, ...about])
  const changed = new Set(fresh.flatMap((event) => apply(state, event).map((one) => one.id)))
  const now = [...changed].flatMap((id) => state.rows.get(id) ?? [])
  return {
    kept: new Map(now.filter((one) => keepsRow(one.message)).map((one) => [one.message.id, one])),
    gone: new Set(now.filter((one) => !keepsRow(one.message)).map((one) => one.message.id)),
    seq: fresh.reduce((high, one) => Math.max(high, one.seq), since),
  }
}
