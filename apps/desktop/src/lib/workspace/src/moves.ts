import type { Kind } from '../../file-ops/src/api'
import type { Rewrote } from '../../file-undo/src/api'
import {
  inTurn,
  invoke,
  isRecord,
  isString,
  Kept,
  log,
  MOST_GONE,
  movedTo,
  onDisk,
  parsed,
  pathKey,
  type Recorded,
  recorded,
  samePath,
  UNLESS_EMPTY,
} from '../../platform/src/api'

export interface Move {
  from: string
  to: string
  kind: Kind
  words?: readonly Rewrote[]
  ended?: boolean
  home?: boolean
  owed?: readonly string[]
}
const MOST_WORDS = 500_000
const isKind = (one: unknown): one is Kind => one === 'file' || one === 'folder' || one === 'space'
const isRewrote = (one: unknown): one is Rewrote =>
  isRecord(one) && isString(one.path) && isString(one.before) && isString(one.after)
function movesIn(saved: unknown): readonly Move[] {
  const read = (one: unknown): Move[] => {
    if (!isRecord(one) || !isString(one.from) || !isString(one.to) || !isKind(one.kind)) return []
    const words = (Array.isArray(one.words) ? one.words : [])
      .filter(isRewrote)
      .map(({ path, before, after }) => ({ path, before, after }))
    const owed = (Array.isArray(one.owed) ? one.owed : []).filter(isString)
    const at = one.ended === true ? { ended: true } : one.home === true ? { home: true } : {}
    return [{ from: one.from, to: one.to, kind: one.kind, words, ...at, ...(owed.length && { owed }) }]
  }
  return Array.isArray(saved) ? saved.flatMap(read) : []
}
export const MOVING = 'orden:moving'
export const movingToo = (text: string, move: Move): string => JSON.stringify([move, ...movesIn(parsed(text))])
const under = new Kept(MOVING, movesIn, { form: UNLESS_EMPTY })
const keyOf = ({ from, to, ended, home }: Move) => JSON.stringify([pathKey(from), pathKey(to), ended, home])
const but = (all: readonly Move[], moves: readonly Move[]) => {
  const going = new Set(moves.map(keyOf))
  return all.filter((one) => !going.delete(keyOf(one)))
}
const newestHome = (all: readonly Move[]): readonly Move[] => {
  let over = all.filter(({ home }) => home).length - MOST_GONE
  return all.filter(({ home }) => !home || over-- <= 0)
}
const alone = (moves: readonly Move[], run: () => Promise<void>): Promise<void> =>
  [...new Set(moves.map(({ from }) => from))]
    .sort()
    .reduceRight((held, from) => () => inTurn(() => `orden:moving ${from}`, held), run)()
function begins(moves: readonly Move[]): void {
  let room = MOST_WORDS
  const begun = moves.map(({ words = [], ...bare }) => {
    room -= words.reduce((sum, one) => sum + one.before.length + one.after.length, 0)
    return room < 0 ? bare : { ...bare, words }
  })
  under.change((all) => [...but(all, moves), ...begun])
}
const drops = (moves: readonly Move[]): void => under.change((all) => but(all, moves))
export const moveBegins = (
  moves: readonly (Move & { kind: 'file' | 'folder' })[],
  rename: (told: Recorded) => Promise<readonly Move[]>,
): Promise<void> =>
  alone(moves, async () => {
    begins(moves)
    let left: readonly Move[] = moves
    try {
      left = await rename(await recorded())
    } finally {
      drops(left)
    }
  })
const wayOf = (from: string, to: string) => JSON.stringify([pathKey(from), pathKey(to)])
export function owes(moves: readonly Pick<Move, 'from' | 'to'>[], owed: readonly string[]): void {
  const ways = new Set(moves.map(({ from, to }) => wayOf(from, to)))
  under.change((all) =>
    all.flatMap((one, at) => (ways.has(wayOf(one.from, placeNow(all, at, one))) ? owedBy(one, owed) : one)),
  )
}
function placeNow(all: readonly Move[], at: number, { to }: Move): string {
  const later = all.slice(at + 1).filter((one) => one.ended)
  return later.reduce((place, one) => movedTo(place, one.from, one.to) ?? place, to)
}
function owedBy({ owed: _was, ...move }: Move, owed: readonly string[]): Move[] {
  return owed.length ? [{ ...move, owed }] : move.home ? [] : [move]
}
function homeAfter(home: Move, moves: readonly Move[]): readonly Move[] {
  let now = home
  for (const { from, to, kind } of moves) {
    const after = (path: string) => movedTo(path, from, to) ?? path
    now = { ...now, to: after(now.to), owed: now.owed?.map(after) ?? [] }
    if (kind === 'space') now.from = after(now.from)
    if (now.from === now.to) return []
  }
  return [now]
}
function homesAfter(all: readonly Move[], moves: readonly Move[]): readonly Move[] {
  const turns = new Map(moves.map((move, at) => [keyOf(move), at]))
  return all.flatMap((one) => {
    if (one.home) return homeAfter(one, moves)
    const at = turns.get(keyOf(one))
    if (at === undefined) return one
    const { from, to, kind, owed = [] } = one
    return owed.length ? homeAfter({ from, to, kind, home: true, owed }, moves.slice(at + 1)) : []
  })
}
export async function moveEnds(moves: readonly Move[]): Promise<void> {
  under.change((all) => {
    const begun = new Map(
      moves.map(({ from, to, kind, ...how }) => [keyOf({ from, to, kind, ...how }), { from, to, kind }]),
    )
    const now = all.map((one) => {
      const key = keyOf(one)
      const move = begun.get(key)
      begun.delete(key)
      return move ? { ...move, ended: true, ...(one.owed && { owed: one.owed }) } : one
    })
    return [...now, ...[...begun.values()].map((move) => ({ ...move, ended: true }))]
  })
  await versionsFollow()
}
const versionsFollow = (): Promise<void> =>
  inTurn(
    () => MOVING,
    (turn) => turn.write(rehomes),
  )
async function rehomes(): Promise<void> {
  const ended: Move[] = []
  for (const move of under.now) {
    const { from, to, kind, home } = move
    if (move.ended) ended.push(move)
    else if (!home && (kind === 'space' || ![await onDisk(from), await onDisk(to)].includes('unread'))) break
  }
  if (!ended.length) return
  const moves = ended.map(({ from, to }) => ({ from, to }))
  const went = await invoke('rehome_snapshots', { moves }).catch((error: unknown) => {
    log('error', `the versions of ${ended.length} moves are not where they went yet - ${String(error)}`)
    return 0
  })
  under.change((all) => newestHome(homesAfter(all, ended.slice(0, went))))
}
export async function finishMoves(finish: (move: Move) => Promise<void>): Promise<void> {
  const finishes = (all: readonly Move[], at: number, move: Move) =>
    alone([move], async () => {
      const to = placeNow(all, at, move)
      const [there, left] = move.kind === 'space' ? ['there', 'gone'] : [await onDisk(to), await onDisk(move.from)]
      if (there === 'there' && (left === 'gone' || samePath(move.from, to))) {
        if (move.from !== to) await finish({ ...move, to })
        if (!move.home) await moveEnds([move])
      } else if (there !== 'unread' && left !== 'unread') drops([move])
    }).catch((error: unknown) => log('error', `${move.from} is not all at ${move.to} yet - ${String(error)}`))
  for (let at = under.now.length - 1; at >= 0; at--) {
    const move = under.now[at]
    if (move && !move.ended && !move.home) await finishes(under.now, at, move)
  }
  await versionsFollow()
  const homes = under.now
  for (const [at, move] of homes.entries()) if (move.home) await finishes(homes, at, move)
}
