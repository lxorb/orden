import {
  amend,
  isNumber,
  isRecord,
  isString,
  readEach,
  recordOf,
  type RootId,
  rootIdOf,
  type SeenRoot,
  stored,
} from '../../platform/src/api'

const KEY = 'orden:left-record'
export interface LeftNote {
  id: string
  version: number
  hash: string
  removed?: true
  away?: true
}
interface Untold {
  from: string
  to: string
}
export interface LeftSpace extends SeenRoot {
  spaceId: string
  root: string
  cursor: number
  shared: boolean
  notes: Record<string, LeftNote>
  moving?: Untold & { id: string }
  untold?: Record<string, Untold>
  drives?: Record<string, RootId>
}
export interface LeftRecord {
  whose: string | null
  spaces: Record<string, LeftSpace>
}
export function recordLeft(saved = stored(KEY)): LeftRecord | null {
  if (!isRecord(saved)) return null
  const spaces: LeftRecord['spaces'] = {}
  for (const [root, one] of Object.entries(isRecord(saved.mirrors) ? saved.mirrors : saved)) {
    const space = spaceIn(root, one)
    if (space) spaces[root] = space
  }
  return { whose: isString(saved.account) ? saved.account : null, spaces }
}
export function spacesLeft(accountId: string, record = recordLeft()): LeftRecord['spaces'] {
  return record && (record.whose ?? accountId) === accountId ? record.spaces : {}
}
export function leaveRecord(accountId: string, made: (held: LeftRecord['spaces']) => LeftRecord['spaces']): void {
  amend(KEY, (was) => ({ account: accountId, mirrors: made(spacesLeft(accountId, recordLeft(was()))) }))
}
function spaceIn(root: string, value: unknown): LeftSpace | null {
  if (!isRecord(value) || !isString(value.spaceId)) return null
  const moving = renameIn(value.moving)
  const untold = readEach(value.untold, renameIn)
  return {
    spaceId: value.spaceId,
    root,
    cursor: isNumber(value.cursor) ? value.cursor : 0,
    shared: value.shared === true,
    notes: readEach(value.notes, noteIn),
    ...(moving && isRecord(value.moving) && isString(value.moving.id)
      ? { moving: { ...moving, id: value.moving.id } }
      : {}),
    ...(Object.keys(untold).length ? { untold } : {}),
    ...(isString(value.rootId) ? { rootId: rootIdOf(value.rootId) } : {}),
    ...(isString(value.left) ? { left: value.left } : {}),
    ...(isRecord(value.drives) ? { drives: recordOf(value.drives, isString) } : {}),
  }
}
function renameIn(value: unknown): Untold | null {
  return isRecord(value) && isString(value.from) && isString(value.to) ? { from: value.from, to: value.to } : null
}
function noteIn(value: unknown): LeftNote | null {
  if (!isRecord(value) || !isString(value.id) || !isString(value.hash) || !isNumber(value.version)) return null
  return {
    id: value.id,
    version: value.version,
    hash: value.hash,
    ...(value.removed === true ? { removed: true } : {}),
    ...(value.away === true ? { away: true } : {}),
  }
}
