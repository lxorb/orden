import { syncStore } from '@orden/contracts'
import { shownPath } from '@orden/markdown/shown'
import type { AgentAnswer } from '../../automation/src/api'
import { workspace } from '../../workspace/src/api'
import { buried } from '../../protect/src/api'
import { folderOf, spaceHolding, within } from '../../platform/src/api'
import type { TrashItem } from '../../trash/src/api'
import type { Space } from '../../workspace/src/api'
import { reachedByOthersIn } from '../../sharing/src/api'
import { asked, type Call, done, need, Refused, reachable } from '../../agent-verbs/src/api'

interface Place {
  space: Space
  at: string
}
function placeOf(item: TrashItem): Place | null {
  const { from } = item
  const space =
    from === undefined
      ? workspace.spaces.find((one) => syncStore()?.remoteIdFor(one.root) === (item.note?.spaceId ?? item.ref))
      : spaceHolding(workspace.spaces, from)
  if (!space) return null
  return { space, at: (from === undefined ? item.note?.path : within(space.root, from)) ?? '' }
}
function whereOf(call: Call, item: TrashItem): { from: string; space: Space | null } | null {
  if (item.kind === 'space') {
    const agent = call.caller.agent
    return agent === null || agent.spaces === 'all' ? { from: '', space: null } : null
  }
  const place = placeOf(item)
  if (!place || !reachable(call).some((one) => one.id === place.space.id)) return null
  return { from: [place.space.name, folderOf(place.at)].filter(Boolean).join('/'), space: place.space }
}
export async function nothingLockedWaits(item: TrashItem | null): Promise<void> {
  const place = item && placeOf(item)
  const waits = (await buried()).waits(item?.ref ?? null, place?.space.root ?? null, place?.at ?? '')
  if (!waits) return
  throw new Refused(
    'protected',
    `${item ? item.name : 'This'} brings back a lock: the reader has to put it back themselves`,
  )
}
function sourceOf(rows: readonly { space: Space | null }[]): string | null {
  const shared = [
    ...new Set(rows.flatMap(({ space }) => (space !== null && reachedByOthersIn(space.root) ? [space.name] : []))),
  ]
  return shared.length ? `shared space ${shared.join(', ')}` : null
}
async function listed(call: Call) {
  const { trash } = await import('../../trash/src/api')
  await trash.load()
  if (trash.error && !trash.items.length) throw new Refused('failed', trash.error)
  return trash.items.flatMap((item) => {
    const where = whereOf(call, item)
    return where === null
      ? []
      : [
          {
            id: item.id,
            kind: item.kind,
            name: item.name,
            from: where.from,
            deleted: item.deletedAt,
            item,
            space: where.space,
          },
        ]
  })
}
export async function recentlyDeleted(call: Call): Promise<AgentAnswer> {
  const op = need(call, 'op')
  const rows = await listed(call)
  if (op === 'list') {
    return done(
      rows.map(({ item: _item, space: _space, ...row }) => row),
      sourceOf(rows),
    )
  }
  if (op !== 'restore') throw new Refused('bad_arguments', 'op is list or restore')
  const id = need(call, 'id')
  const found = rows.find((row) => row.id === id)
  if (!found) throw new Refused('not_found', `nothing called ${id} is in Recently deleted`)
  const { trash } = await import('../../trash/src/api')
  if (!trash.restorable(found.item)) {
    throw new Refused('read_only', `${found.from} is shared with you to read`)
  }
  await nothingLockedWaits(found.item)
  const question = await asked(call, null, `Put back ${shownPath(found.name)}`)
  if (question) return question
  await trash.restore(found.item)
  if (trash.error) throw new Refused('failed', trash.error)
  return done({ id, name: found.name, from: found.from, restored: true })
}
