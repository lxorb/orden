import {
  amend,
  asRecord,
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
type LeftSpaces = Record<string, LeftSpace>
export function spacesLeft(accountId: string, saved = stored(KEY)): LeftSpaces {
  if (!isRecord(saved) || saved.account !== accountId) return {}
  const all = Object.entries(asRecord(saved.mirrors)).map(([root, one]) => [root, spaceIn(root, one)] as const)
  return Object.fromEntries(all.filter((one): one is [string, LeftSpace] => one[1] !== null))
}
export function leaveRecord(accountId: string, made: (held: LeftSpaces) => LeftSpaces, guest?: string): void {
  const { from, ...saved } = asRecord(stored(KEY))
  const isOwn = saved.account === accountId
  if (guest !== undefined && !(isOwn && guest === from)) return
  amend(KEY, () => ({
    ...saved,
    mirrors: isOwn ? made(spacesLeft(accountId, saved)) : {},
    ...(isOwn && guest === undefined ? { from } : {}),
  }))
}
export function spaceIn(root: string, value: unknown): LeftSpace | null {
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
