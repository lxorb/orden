import {
  INBOX_PAGE,
  inboxChangesOf,
  inboxFits,
  mergedInbox,
  MOST_INBOX_ITEMS,
  type InboxChange,
  type InboxFields,
  type InboxHeld,
  type InboxItem,
  type InboxPage,
  type InboxStamps,
} from '@orden/sync-core'
import type { Env } from '../../sync-server/src/api'
import { keptRoutes, numbered } from './kept'

const TRIES = 4
interface Stored {
  id: string
  fields: string
  stamps: string
  seq: number
  at: number
}
const itemOf = (row: Stored): InboxItem => ({
  id: row.id,
  fields: JSON.parse(row.fields) as InboxFields,
  stamps: JSON.parse(row.stamps) as InboxStamps,
  seq: row.seq,
  at: row.at,
})
const items = numbered<Stored>({
  rows: 'inbox_items',
  cursor: 'inbox_cursor',
  keys: ['id'],
  fields: ['fields', 'stamps'],
  most: MOST_INBOX_ITEMS,
  page: INBOX_PAGE,
  moved: "kept.seq is not json_extract(sent.value, '$.was')",
})
async function inboxSince(env: Env, userId: string, since: number): Promise<InboxPage> {
  const { rows, ...page } = await items.since(env, userId, since)
  return { items: rows.map(itemOf), ...page }
}
async function heldOf(
  env: Env,
  userId: string,
  ids: readonly string[],
): Promise<Map<string, InboxHeld & { seq: number }>> {
  const { results } = await env.DB.prepare(
    `select id, fields, stamps, seq, at from inbox_items
      where user_id = ?1 and id in (select value from json_each(?2))`,
  )
    .bind(userId, JSON.stringify(ids))
    .all<Stored>()
  return new Map(results.map((row) => [row.id, itemOf(row)]))
}
export async function heldInbox(env: Env, userId: string, id: string): Promise<InboxHeld | null> {
  return (await heldOf(env, userId, [id])).get(id) ?? null
}
function together(changes: readonly InboxChange[]): InboxChange[] {
  const byId = new Map<string, InboxChange>()
  for (const change of changes) {
    const was = byId.get(change.id)
    const { fields, stamps } = was ? mergedInbox(was, change) : change
    byId.set(change.id, { id: change.id, fields, stamps, base: { ...change.base, ...was?.base } })
  }
  return [...byId.values()]
}
export async function writeInbox(
  env: Env,
  userId: string,
  sent: readonly InboxChange[],
  by: string,
  judge: ((held: InboxHeld | null) => void) | null,
): Promise<{ cursor: number } | 'full' | 'busy'> {
  let changes = together(sent)
  let cursor = 0
  for (let tries = 0; tries < TRIES; tries += 1) {
    const held = await heldOf(
      env,
      userId,
      changes.map((one) => one.id),
    )
    const plans: { id: string; fields: string; stamps: string; was: number | null }[] = []
    for (const change of changes) {
      const was = held.get(change.id) ?? null
      judge?.(was)
      const merged = mergedInbox(was, change)
      if (!merged.changed || !inboxFits({ id: change.id, ...merged })) continue
      plans.push({
        id: change.id,
        fields: JSON.stringify(merged.fields),
        stamps: JSON.stringify(merged.stamps),
        was: was?.seq ?? null,
      })
    }
    if (!plans.length) return { cursor }
    const done = await items.write(env, userId, plans, by)
    if (done === 'full') return 'full'
    cursor = done.last
    const again = new Set(done.lost.map((one) => one.id))
    changes = changes.filter((one) => again.has(one.id))
    if (!changes.length) return { cursor }
  }
  return 'busy'
}
export const inbox = keptRoutes({
  since: inboxSince,
  changesOf: inboxChangesOf,
  write: (env, userId, changes, by) => writeInbox(env, userId, changes, by, null),
  notAChange: 'that is not a change to the inbox',
  tooMany: 'that is more to-dos than an account’s inbox keeps',
})
