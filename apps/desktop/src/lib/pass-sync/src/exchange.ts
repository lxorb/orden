import type { Changes, ItemRow as WireItem } from '@orden/pass/wire'
import { inTurn } from '../../platform/src/api'
import { waitingFiles } from './file-queue'
import { onePlace } from './one-place'
import { refOf } from './local'
import type { Exchange, SyncWorld } from './sync-world'
import { appliedChanges, type Pulled } from './pull'
import { pushed } from './push'
import { NoPass } from './sync'
import { cursorOf } from './synced'

export type Outcome = 'synced' | 'unsent' | 'old-server' | 'conflict' | 'other-account'
const ROUNDS = 3
const PATIENCE = 60 * 60_000
async function insideNew(world: SyncWorld, changes: Changes): Promise<WireItem[]> {
  const known = new Set((await world.rows.vaults()).filter((one) => !one.deleted).map((one) => one.id))
  const items: WireItem[] = []
  for (const row of changes.vaults) {
    if (!row.deleted && row.key !== null && !known.has(row.id)) items.push(...(await world.api.allVaultItems(row.id)))
  }
  return items
}
async function pulledAll(world: Exchange, from: number): Promise<Pulled> {
  let since = from
  for (;;) {
    const changes = await world.api.changes(since)
    const inside = since > 0 ? await insideNew(world, changes) : []
    const pulled = await world.whole((held) => appliedChanges(world, held, changes, inside))
    if (pulled !== 'pulled') return pulled
    world.invited(changes.invites)
    since = changes.seq
    if (!changes.more) return 'pulled'
  }
}
async function isAllSent({ rows }: SyncWorld): Promise<boolean> {
  const own = [await rows.keyring(), ...(await rows.vaults()), ...(await rows.items())]
  return !own.some((one) => one?.pending) && !(await waitingFiles(rows)).length
}
async function metInOne(world: Exchange): Promise<boolean> {
  const filesAt = new Map<string, ReadonlySet<string>>()
  let met = false
  for (;;) {
    const next = await world.whole((held) => onePlace(world, held, filesAt))
    if (next === 'apart') return met
    if (next === 'met') met = true
    else filesAt.set(refOf(next), new Set(await (await world.files?.())?.api.list(next.vault, next.id).catch(() => [])))
  }
}
async function exchanged(world: Exchange): Promise<Outcome> {
  const cursor = await cursorOf(world.rows)
  if (cursor && cursor.account !== world.account) return 'other-account'
  for (let round = 0; round < ROUNDS; round++) {
    const sent = await pushed(world)
    if (sent === 'conflict') return 'conflict'
    const seq = (await cursorOf(world.rows))?.seq ?? 0
    const took = await pulledAll(world, seq)
    if (took === 'conflict') return 'conflict'
    const met = await metInOne(world)
    if (!met && (sent === 'stuck' || (await isAllSent(world)))) break
  }
  return (await isAllSent(world)) ? 'synced' : 'unsent'
}
export async function syncOnce(world: SyncWorld): Promise<Outcome> {
  try {
    return await inTurn(
      () => 'orden:pass-sync',
      (turn) =>
        exchanged({
          ...world,
          gone: new Set(),
          exclusive: (run) => turn.write(() => world.exclusive(run)),
          whole: (run) => turn.write(() => world.whole(run)),
        }),
      PATIENCE,
    )
  } catch (error) {
    if (error instanceof NoPass) return 'old-server'
    throw error
  }
}
