import type { Cause } from '@orden/contracts'
import { inFlight } from '../../file-ops/src/late'
import type { FileStep, Rewrote } from '../../file-undo/src/api'
import {
  answered,
  folderOf,
  invoke,
  joinPath,
  kindOnDisk,
  nameOf,
  pathKey,
  samePath,
  spaceHolding,
  within,
} from '../../platform/src/api'
import { mayLeaveShared } from '../../sharing/src/api'
import { rowIds } from '../../tree/src/api'
import { leavingSpace } from './leaving-space'
import { each, type Ended, TOGETHER } from './left'
import { moveBegins } from './moves'
import type { Workspace } from './services'

export type How = 'follows' | 'nests' | 'carries'
export interface Goer {
  from: string
  to: string
  kind: 'file' | 'folder'
  away?: Awaited<ReturnType<typeof leavingSpace>> | undefined
}
export type Rows = Ended<Goer, string>
export type Shifted = Pick<Goer, 'from' | 'to'>
interface Asked {
  how: How | undefined
  asked: boolean
  cause: Cause | null
}
interface Relocating {
  hold?: boolean
  cause?: Cause | null
  record?: (went: readonly Goer[], relinks: Rewrote[]) => unknown
}
const staysIn = (from: string, into: string): boolean =>
  samePath(joinPath(into, nameOf(from)), from) || within(from, into) !== null
export async function movingRows(ws: Workspace, folder: string, ids: readonly string[], how: Asked): Promise<Rows> {
  let ended: Rows = { went: [], left: [] }
  const into = rowIds.pathOf(folder)
  const ats = ids.flatMap((id) => rowIds.pathOf(id) ?? [])
  if (into === undefined || ats.every((at) => staysIn(at, into))) return ended
  if (!(await ws.takesWritesAt(...ats, into))) return ended
  if (!how.asked && (await mayLeaveShared(ats, into)) === false) return ended
  await ws.withRows([folder, ...ids], async ([into, ...ats]) => {
    const froms = ats.filter((at) => at !== null)
    if (into) ended = await moving(ws, froms, into, how)
  })
  return ended
}
async function moving(ws: Workspace, froms: readonly string[], into: string, { how, cause }: Asked): Promise<Rows> {
  const going = froms.filter((from) => !staysIn(from, into))
  const leaving = going.filter((from) => {
    const space = spaceHolding(ws.spaces, from)
    return space !== null && within(space.root, into) === null
  })
  const landing = (from: string) => joinPath(into, nameOf(from))
  const claims = new Map([...going].reverse().map((from) => [pathKey(landing(from)), from]))
  const ready = async (from: string): Promise<Goer> => {
    const to = landing(from)
    if (claims.get(pathKey(to)) !== from) throw new Error(`${to} is where another of these goes`)
    const kind = await kindOnDisk(from)
    return { from, to, kind, away: leaving.includes(from) ? await leavingSpace(ws, from, into, to) : undefined }
  }
  const { went: goers, left, why } = await each(going, ready, leaving.length ? 1 : TOGETHER)
  if (leaving.length) await ws.savedUnder(leaving)
  const ended = await relocated(ws, goers, {
    cause,
    record: async (went, relinks) => {
      const steps: FileStep[] = []
      for (const { from, to, kind, away } of went) {
        const step = { kind: 'move' as const, from, to, folder: kind === 'folder', ...(await away?.carry()) }
        steps.push({ ...step, relinks: steps.length ? [] : relinks, ...(how ? { [how]: true } : {}) })
      }
      ws.undone.recordFor(cause?.act ?? {}, ...steps)
    },
  })
  for (const folder of new Set(ended.went.map(({ from }) => folderOf(from)))) await ws.unnest(folder)
  return { went: ended.went, left: [...left, ...ended.left.map(({ from }) => from)], why: why ?? ended.why }
}
export async function relocated(
  ws: Workspace,
  goers: readonly Goer[],
  { hold, cause, record }: Relocating,
): Promise<Ended<Goer>> {
  let ended: Ended<Goer> = { went: [], left: [] }
  const lands = async () => {
    ended = await renamedOnDisk(ws, goers, hold ? { hold } : {})
    await each(ended.left, async ({ from, to, kind, away }) => {
      ws.showMove(to, from, kind, false)
      await away?.back()
    })
    if (!ended.went.length) return
    await record?.(ended.went, await ws.relinked(ended.went))
    await ws.filesMoved(ended.went, {}, cause)
  }
  for (const { from, to, kind } of goers) ws.showMove(from, to, kind)
  const [froms, tos] = [goers.map(({ from }) => from), goers.map(({ to }) => to)]
  await inFlight(tos, () => (hold ? lands() : ws.holdingUnder(froms, lands)))
  await ws.loadTree()
  return ended
}
export async function renamedOnDisk<G extends Goer>(
  ws: Pick<Workspace, 'fileOps' | 'moveOf'>,
  goers: readonly G[],
  how: { hold?: boolean } = {},
): Promise<Ended<G>> {
  let ended: Ended<G> = { went: [], left: [...goers] }
  const rename = async (goer: G) => {
    const { from, to, kind } = goer
    const renames = () => answered([from], () => invoke('rename_note', { from, to, ...how }))
    await ws.fileOps.doing(ws.moveOf(from, to, kind), renames)
    return goer
  }
  const moves = goers.map(({ from, to, kind, away }) => ({ from, to, kind, words: away?.words ?? [] }))
  await moveBegins(moves, async () => (ended = await each(goers, rename, TOGETHER)).left).catch(
    (error: unknown) => (ended.why ??= error),
  )
  return ended
}
