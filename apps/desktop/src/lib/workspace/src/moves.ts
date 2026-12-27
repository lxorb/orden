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
    return [{ from: one.from, to: one.to, kind: one.kind, words, ...(one.ended === true && { ended: true }) }]
  }
  return Array.isArray(saved) ? saved.flatMap(read) : []
}
export const MOVING = 'orden:moving'
export const movingToo = (text: string, move: Move): string => JSON.stringify([move, ...movesIn(parsed(text))])
const under = new Kept(MOVING, movesIn, { form: UNLESS_EMPTY })
const same = (one: Move, { from, to, ended }: Move) =>
  samePath(one.from, from) && samePath(one.to, to) && one.ended === ended
const but = (all: readonly Move[], move: Move) => {
  const first = all.findIndex((one) => same(one, move))
  return all.filter((_, at) => at !== first)
}
const alone = <T>({ from }: Move, run: () => Promise<T>) => inTurn(() => `orden:moving ${from}`, run)
function begins(move: Move): void {
  const { words = [], ...bare } = move
  const long = words.reduce((sum, one) => sum + one.before.length + one.after.length, 0) > MOST_WORDS
  under.change((all) => [...but(all, move), long ? bare : move].slice(-MOST_GONE))
}
const drops = (move: Move): void => under.change((all) => but(all, move))
export const moveBegins = (
  move: Move & { kind: 'file' | 'folder' },
  rename: (told: Recorded) => Promise<unknown>,
): Promise<void> =>
  alone(move, async () => {
    begins(move)
    try {
      await rename(await recorded())
    } catch (error) {
      drops(move)
      throw error
    }
  })
export async function moveEnds(move: Move): Promise<void> {
  const { from, to, kind } = move
  const ended = { from, to, kind, ended: true }
  under.change((all) => {
    const at = all.findIndex((one) => same(one, move))
    return at < 0 ? [...all, ended].slice(-MOST_GONE) : all.map((one, i) => (i === at ? ended : one))
  })
  await versionsFollow()
}
const versionsFollow = (): Promise<void> =>
  inTurn(
    () => MOVING,
    (turn) => turn.write(rehomes),
  )
async function rehomes(): Promise<void> {
  for (const move of under.now) {
    const { from, to, kind, ended } = move
    try {
      if (!ended && kind !== 'space' && [await onDisk(from), await onDisk(to)].includes('unread')) continue
      if (!ended) return
      await invoke('rehome_snapshots', { from, to })
      drops(move)
    } catch (error) {
      log('error', `the versions of ${from} are not at ${to} yet - ${String(error)}`)
      return
    }
  }
}
export async function finishMoves(finish: (move: Move) => Promise<void>): Promise<void> {
  for (let at = under.now.length - 1; at >= 0; at--) {
    const move = under.now[at]
    if (!move || move.ended) continue
    const later = under.now.slice(at + 1).filter((one) => one.ended)
    const to = later.reduce((place, one) => movedTo(place, one.from, one.to) ?? place, move.to)
    await alone(move, async () => {
      const [there, left] = move.kind === 'space' ? ['there', 'gone'] : [await onDisk(to), await onDisk(move.from)]
      if (there === 'there' && (left === 'gone' || samePath(move.from, to))) {
        if (move.from !== to) await finish({ ...move, to })
        await moveEnds(move)
      } else if (there !== 'unread' && left !== 'unread') drops(move)
    }).catch((error: unknown) => log('error', `${move.from} is not all at ${move.to} yet - ${String(error)}`))
  }
  await versionsFollow()
}
