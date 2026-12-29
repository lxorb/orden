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
const same = (one: Move, { from, to, ended, home }: Move) =>
  samePath(one.from, from) && samePath(one.to, to) && one.ended === ended && one.home === home
const but = (all: readonly Move[], moves: readonly Move[]) => {
  const going = [...moves]
  return all.filter((one) => {
    const at = going.findIndex((move) => same(one, move))
    if (at >= 0) going.splice(at, 1)
    return at < 0
  })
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
export const owes = (moves: readonly Pick<Move, 'from' | 'to'>[], owed: readonly string[]): void =>
  under.change((all) =>
    all.flatMap((one, at) => {
      const now = placeNow(all, at, one)
      const goes = moves.some(({ from, to }) => samePath(one.from, from) && samePath(now, to))
      return goes ? owedBy(one, owed) : one
    }),
  )
function placeNow(all: readonly Move[], at: number, { to }: Move): string {
  const later = all.slice(at + 1).filter((one) => one.ended)
  return later.reduce((place, one) => movedTo(place, one.from, one.to) ?? place, to)
}
function owedBy({ owed: _was, ...move }: Move, owed: readonly string[]): Move[] {
  return owed.length ? [{ ...move, owed }] : move.home ? [] : [move]
}
const homeAfter = (all: readonly Move[], move: Move): readonly Move[] => {
  const { from, to, kind, owed = [] } = move
  const after = (path: string) => movedTo(path, from, to) ?? path
  return all.flatMap((one) => {
    if (same(one, move)) return owed.length ? { from, to, kind, home: true, owed } : []
    if (!one.home) return one
    const now = { ...one, to: after(one.to), owed: one.owed?.map(after) ?? [] }
    if (kind === 'space') now.from = after(one.from)
    return now.from === now.to ? [] : now
  })
}
export async function moveEnds(moves: readonly Move[]): Promise<void> {
  under.change((all) => {
    const now = [...all]
    for (const move of moves) {
      const { from, to, kind } = move
      const at = now.findIndex((one) => same(one, move))
      const { owed } = now[at] ?? {}
      now.splice(at < 0 ? now.length : at, 1, { from, to, kind, ended: true, ...(owed && { owed }) })
    }
    return now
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
  under.change((all) => newestHome(ended.slice(0, went).reduce(homeAfter, all)))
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
