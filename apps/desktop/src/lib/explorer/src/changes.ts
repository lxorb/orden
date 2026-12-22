import type { PickedFile } from '@orden/contracts'
import { freePath } from '@orden/markdown/paths'
import { message, prompt } from '../../ui-kit/src/api'
import { fileAsking, fileClipboard, notices, SHARED_TO_READ, workspace } from '../../workspace/src/api'
import { canWriteAt } from '../../sharing/src/api'
import { folderOf, nameOf, invoke, joinPath, samePath, within } from '../../platform/src/api'
import type { OutsideStep } from '../../file-undo/src/api'
import {
  type Clash,
  clashesIn,
  deleteForGood,
  type Failed,
  listFolder,
  makeIn,
  peekAt,
  renameTo,
  transfer,
  type Transferred,
  trashPaths,
  type Trashing,
} from './commands'
import { parentOf } from './crumbs'
import { jobs } from './jobs.svelte'
import { inASpace } from './open'
import { crossing } from './renaming'
import type { ExplorerView } from './view.svelte'

const MOST_BROUGHT = 48 * 1024 * 1024
function record(steps: OutsideStep[]) {
  if (steps.length) workspace.undone.record({ kind: 'outside', steps })
}
const split = (paths: readonly string[]): { inside: string[]; outside: string[] } => ({
  inside: paths.filter((one) => inASpace(one)),
  outside: paths.filter((one) => !inASpace(one)),
})
function refused(view: ExplorerView, folder: string): string | null {
  if (!canWriteAt(folder)) return SHARED_TO_READ
  if (inASpace(folder)) return null
  return view.listing?.refused.find((one) => within(one.path, folder) !== null)?.said ?? null
}
export const landsIn = (view: ExplorerView, folder: string): boolean => refused(view, folder) === null
export const changeable = (view: ExplorerView): boolean => !!view.listing && landsIn(view, view.listing.path)
export const otherFolder = (others: readonly ExplorerView[]): string | null =>
  others.find((one) => changeable(one))?.listing?.path ?? null
export function takesChanges(view: ExplorerView, folder = view.listing?.path): boolean {
  const said = folder === undefined ? '' : refused(view, folder)
  if (said) view.tell(said)
  return said === null
}
export const takenNames = (names: readonly string[]): Set<string> => new Set(names.map((one) => one.toLowerCase()))
export const freeName = (taken: ReadonlySet<string>, name: string): string =>
  freePath(name, (candidate) => taken.has(candidate.toLowerCase()))
export async function newFolder(view: ExplorerView) {
  const folder = view.listing?.path
  if (!folder || !takesChanges(view)) return
  try {
    let path: string
    if (inASpace(folder)) {
      path = await invoke<string>('fresh_folder', { path: joinPath(folder, 'New folder') })
      workspace.undone.record({ kind: 'create', path, folder: true })
      await workspace.loadTree()
    } else {
      path = await makeIn(folder, 'New folder', false)
      record([{ op: 'made', path }])
    }
    await view.reload()
    const name = nameOf(path)
    if (!view.names.includes(name)) {
      view.filter = ''
      view.endSearch()
    }
    view.pick(name, 'one')
    view.renaming = name
  } catch (error) {
    view.tell(message(error, 'could not make the folder'))
  }
}
export async function renamePath(view: ExplorerView, from: string, name: string) {
  const clean = name.trim()
  if (!clean || clean === nameOf(from) || !takesChanges(view)) return
  try {
    let to: string
    if (inASpace(from)) {
      await workspace.rename(from, clean)
      to = joinPath(folderOf(from), clean)
    } else {
      to = await renameTo(from, clean)
      record([{ op: 'moved', pairs: [{ from, to }] }])
    }
    const picked = view.search ? view.search.moved(from, to) : nameOf(to)
    await view.reload()
    if (picked !== null) view.pick(picked, 'one')
  } catch (error) {
    view.tell(message(error, 'could not rename this'))
  }
}
const stayedSaid = (failed: readonly Failed[] | undefined): string | null =>
  failed?.length ? failed.map((one) => one.why).join('; ') : null
type Verb = 'Move' | 'Copy' | 'Duplicate' | 'Delete'
async function mayChange(view: ExplorerView | null, verb: Verb, paths: readonly string[], to?: string) {
  const { mayChange: may, rowOf } = await fileAsking()
  const folders = new Set(view?.listing?.entries.filter((one) => one.folder).map((one) => view.pathOf(one.name)))
  const from = verb === 'Move' ? commonFolder(paths) : null
  return may(
    verb,
    paths.map((path) => rowOf(path, folders.has(path))),
    { from, ...(to === undefined ? {} : { to }) },
  )
}
function commonFolder(paths: readonly string[]): string | null {
  const [first, ...rest] = new Set(paths.map((path) => folderOf(path)))
  return rest.length ? null : (first ?? null)
}
export async function trash(view: ExplorerView, paths: readonly string[], asked = false) {
  if (!paths.length || !takesChanges(view)) return
  const { inside, outside } = split(paths)
  if (!asked && outside.length && !(await mayChange(view, 'Delete', paths))) return
  await workspace.undone.batch(async () => {
    if (inside.length) await workspace.removeMany(inside, asked || outside.length > 0)
    if (outside.length) await toTrash(outside, (said) => view.tell(said), !asked)
  })
  await view.reload()
}
async function toTrash(paths: readonly string[], tell: (said: string) => void, asks = true): Promise<string[]> {
  try {
    const tickets = await trashPaths(paths)
    record([{ op: 'trashed', tickets }])
    return tickets.map((one) => one.path)
  } catch (error) {
    const { went = [], failed = [], binless = [] } = error as Partial<Trashing>
    if (went.length) record([{ op: 'trashed', tickets: went }])
    const asking = asks ? binless : []
    const stayed = failed.filter((one) => !asking.includes(one.path))
    if (stayed.length || !asking.length) tell(stayedSaid(stayed) ?? message(error, 'could not move this to the trash'))
    const gone = asking.length && (await sureForGood(asking)) ? await goneForGood(asking, tell) : []
    return [...went.map((one) => one.path), ...gone]
  }
}
const sureForGood = (paths: readonly string[]): Promise<boolean> =>
  prompt.confirm({
    title: paths.length === 1 ? 'Delete 1 item for good?' : `Delete ${paths.length} items for good?`,
    detail: 'This cannot be undone.',
    confirmLabel: 'Delete for good',
    danger: true,
  })
async function goneForGood(paths: readonly string[], tell: (said: string) => void): Promise<string[]> {
  try {
    await deleteForGood(paths)
    return [...paths]
  } catch (error) {
    const stayed = Array.isArray(error) ? (error as Failed[]) : undefined
    tell(stayedSaid(stayed) ?? message(error, 'could not delete this'))
    return stayed
      ? leftOf(
          paths,
          stayed.map((one) => one.path),
        )
      : []
  }
}
const leftOf = (paths: readonly string[], gone: readonly string[]): string[] =>
  paths.filter((one) => !gone.some((path) => samePath(path, one)))
export async function removeForGood(view: ExplorerView, paths: readonly string[]) {
  if (!paths.length || !takesChanges(view)) return
  const { inside, outside } = split(paths)
  if (!outside.length) {
    await trash(view, inside)
    return
  }
  if (!(await sureForGood(outside))) return
  await trash(view, inside, true)
  await goneForGood(outside, (said) => view.tell(said))
  await view.reload()
}
export async function paste(view: ExplorerView, into?: string) {
  const folder = into ?? view.listing?.path
  const paths = [...fileClipboard.paths]
  if (!folder || !paths.length || !takesChanges(view, folder)) return
  const cut = fileClipboard.cut
  if (cut) fileClipboard.hold([], false)
  const left = await carry(view, paths, folder, cut ? 'move' : 'copy')
  if (cut && left.length && !fileClipboard.paths.length) fileClipboard.hold(left, true)
}
export async function duplicate(view: ExplorerView, paths: readonly string[]) {
  const folder = view.listing?.path
  if (!folder || !paths.length || !takesChanges(view)) return
  if (!(await mayChange(view, 'Duplicate', paths))) return
  const beside = new Map<string, string[]>()
  for (const path of paths) {
    const at = (view.search ? parentOf(path) : null) ?? folder
    const some = beside.get(at)
    if (some) some.push(path)
    else beside.set(at, [path])
  }
  await workspace.undone.batch(async () => {
    for (const [at, some] of beside) await carry(view, some, at, 'copy', { asked: true })
  })
}
export async function carry(
  view: ExplorerView | null,
  sources: readonly string[],
  folder: string,
  how: 'copy' | 'move',
  { fenced = false, asked = fenced }: { fenced?: boolean; asked?: boolean } = {},
): Promise<string[]> {
  const { inside, outside } = split(sources)
  const tell = (said: string) => (view ? view.tell(said) : void notices().then(({ gateNote }) => gateNote.show(said)))
  const into = inASpace(folder)
  const shared = into || how === 'copy' ? [] : inside.filter((one) => !canWriteAt(one))
  if (shared.length && !(await workspace.asksOwnCopy(shared.map((one) => nameOf(one))))) return [...sources]
  const answered = asked || shared.length > 0
  const names = into ? [] : await clashesIn([...inside, ...outside], folder).catch(() => [])
  const clash = names.length ? await clashFor(names) : 'keep'
  if (clash === null) return [...sources]
  const mixed = !into || outside.length > 0
  if (!answered && mixed && !names.length) {
    if (!(await mayChange(view, how === 'move' ? 'Move' : 'Copy', sources, folder))) return [...sources]
  }
  const settled = answered || mixed
  const left: string[] = []
  await workspace.undone.batch(async () => {
    if (into) {
      if (inside.length && how === 'move')
        left.push(...(await workspace.moveLeaving(inside, folder, false, settled)).left)
      else if (inside.length) left.push(...(await workspace.copyMany(inside, folder, settled)))
      if (outside.length) left.push(...(await bringInto(outside, folder, how === 'move', tell)))
      return
    }
    const staying = how === 'move' ? inside : []
    const carried = await across([...outside, ...inside], folder, { how, clash, staying, fenced }, tell)
    const going = carried.stayed.filter((one) => canWriteAt(one))
    if (going.length) left.push(...(await workspace.removeMany(going, true)))
    left.push(...carried.left)
  })
  await view?.reload()
  return left
}
interface Carrying {
  how: 'copy' | 'move'
  clash: Clash
  staying: readonly string[]
  fenced: boolean
}
async function across(
  sources: readonly string[],
  folder: string,
  { how, clash, staying, fenced }: Carrying,
  tell: (said: string) => void,
): Promise<{ left: string[]; stayed: string[] }> {
  const label =
    how === 'move'
      ? sources.length === 1
        ? 'Moving 1 item'
        : `Moving ${sources.length} items`
      : sources.length === 1
        ? 'Copying 1 item'
        : `Copying ${sources.length} items`
  let done: Transferred
  try {
    done = await jobs.run(label, (id) => transfer(id, sources, folder, how, clash, staying, fenced))
  } catch (error) {
    tell(message(error, 'could not copy this'))
    return { left: [...sources], stayed: [] }
  }
  const went = done.done.filter((one) => !one.stayed).map(({ from, to }) => ({ from, to }))
  const kept = done.done.filter((one) => one.stayed).map(({ from, to }) => ({ from, to }))
  const steps: OutsideStep[] = []
  if (done.replaced.length) steps.push({ op: 'replaced', tickets: done.replaced })
  if (went.length) steps.push({ op: how === 'move' ? 'moved' : 'copied', pairs: went })
  if (kept.length) steps.push({ op: 'copied', pairs: kept })
  record(steps)
  const [failed] = done.failed
  if (failed) tell(`${nameOf(failed.path)}: ${failed.why}`)
  return {
    left: leftOf(
      sources,
      done.done.map((one) => one.from),
    ),
    stayed: kept.map((one) => one.from),
  }
}
async function clashFor(names: readonly string[]): Promise<Clash | null> {
  const [only, ...more] = names
  const answer = await prompt.choose({
    title:
      only !== undefined && !more.length
        ? `${only} is already here`
        : names.length === 1
          ? '1 name is already here'
          : `${names.length} names are already here`,
    options: [
      { id: 'keep', label: 'Keep both', lands: true },
      { id: 'replace', label: 'Replace', danger: true },
      { id: 'skip', label: 'Skip' },
    ],
  })
  return answer === 'keep' || answer === 'replace' || answer === 'skip' ? answer : null
}
async function bringInto(paths: readonly string[], folder: string, moving: boolean, tell: (said: string) => void) {
  const brought = new Map<string, PickedFile[]>()
  const partly = new Set<string>()
  const tops = takenNames([])
  for (const path of paths) {
    const top = freeName(tops, nameOf(path))
    tops.add(top.toLowerCase())
    const files: PickedFile[] = []
    if (!(await gather(path, top, files))) partly.add(path)
    brought.set(path, files)
  }
  if (moving) for (const path of partly) tell(`Not all of ${nameOf(path)} could be brought in, so it stays`)
  const every = [...brought.values()].flat()
  if (!every.length) return [...paths]
  const landed = new Set(
    await workspace.bringIn(every, folder, true, moving).catch((error: unknown) => {
      tell(message(error, 'could not copy this'))
      return []
    }),
  )
  const whole = [...brought].flatMap(([path, files]) =>
    !partly.has(path) && files.every((one) => landed.has(one)) ? [path] : [],
  )
  return leftOf(paths, moving && whole.length ? await toTrash(whole, tell) : whole)
}
async function gather(path: string, under: string, into: PickedFile[]): Promise<boolean> {
  const listing = await listFolder(path).catch(() => null)
  if (!listing) {
    into.push(broughtFile(path, under))
    return true
  }
  let all = !listing.cut && listing.entries.length > 0
  for (const one of listing.entries) {
    const inner = joinPath(listing.path, one.name)
    if (one.kind === 'link') all = false
    else if (one.folder) all = (await gather(inner, `${under}/${one.name}`, into)) && all
    else into.push(broughtFile(inner, `${under}/${one.name}`))
  }
  return all
}
function broughtFile(path: string, under: string): PickedFile {
  const nested = under.includes('/')
  return {
    name: nameOf(under),
    ...(nested ? { webkitRelativePath: under } : {}),
    arrayBuffer: async () => {
      const read = await peekAt(path, MOST_BROUGHT)
      if (read.cut) throw new Error('This file is too large to bring into a space.')
      return read.bytes.slice().buffer
    },
  }
}
async function putBack(staged: readonly { from: string; at: string }[], done: readonly { from: string; to: string }[]) {
  const left = new Set(staged.map((one) => one.from))
  for (const [index, { from, to }] of [...done.entries()].reverse()) {
    const aside = staged[index]?.at ?? from
    await renameTo(to, nameOf(aside)).catch(() => left.delete(from))
  }
  for (const { from, at } of staged) {
    if (left.has(from) && at !== from) await renameTo(at, nameOf(from)).catch(() => undefined)
  }
}
export async function renameMany(view: ExplorerView, pairs: readonly { from: string; name: string }[]) {
  const moving = pairs.filter(({ from, name }) => nameOf(from) !== name)
  if (!moving.length || !takesChanges(view)) return
  const folder = view.listing?.path ?? ''
  if (inASpace(folder)) {
    let failed: unknown = null
    const went: { from: string; to: string }[] = []
    await workspace.undone.batch(async () => {
      for (const { from, name } of moving) {
        await workspace.rename(from, name).then(
          () => went.push({ from, to: joinPath(folderOf(from), name) }),
          (error: unknown) => (failed ??= error),
        )
      }
    })
    if (failed !== null) view.tell(message(failed, 'could not rename this'))
    view.search?.movedAll(went)
    await view.reload()
    return
  }
  const crosses = crossing(moving)
  const done: { from: string; to: string }[] = []
  const staged: { from: string; at: string; name: string }[] = []
  try {
    for (const [index, { from, name }] of moving.entries()) {
      const at = crosses ? await renameTo(from, `.orden-renaming-${index}`) : from
      staged.push({ from, at, name })
    }
    for (const { from, at, name } of staged) done.push({ from, to: await renameTo(at, name) })
  } catch (error) {
    if (crosses) await putBack(staged, done.splice(0))
    view.tell(message(error, 'could not rename this'))
  }
  record(done.length ? [{ op: 'moved', pairs: done }] : [])
  view.search?.movedAll(done)
  await view.reload()
}
