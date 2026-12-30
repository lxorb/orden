import type { Entry, Read, Took } from '@orden/contracts'
import { freeName as freeWhole } from '@orden/markdown/paths'
import { type Gives, invoke as crate } from '../../../crate/src/api'
import {
  binned,
  folderOf,
  HALF_SPACE,
  isRecord,
  joinPath,
  keepOwn,
  KEPT_HOME,
  log,
  lookThrough,
  nameOf,
  onePerKey,
  parsed,
  safeName,
  samePath,
  SPACES_KEY,
  spacesFrom,
  stored,
} from '../../../platform/src/api'
import type { Listing } from '../web/store'
import { foldedAs } from './folder'
import { foldsCase, mountInternal } from './mount'
import { type Mounted, mounts, rootAt, unmount } from './roots'

interface Space {
  name: string
  path: string
}
const same = (one: string, other: string) => foldedAs(one, foldsCase()) === foldedAs(other, foldsCase())
export async function home(): Promise<string> {
  return joinPath(await crate('spaces_root'), KEPT_HOME)
}
export type Kept = Gives<'kept_spaces'>
interface Found extends Space {
  from: string | null
}
let finding: Promise<Found[]> | null = null
export function keptSpaces(ahead: Kept | null = null): Promise<Found[]> {
  finding ??= find(ahead).finally(() => {
    finding = null
  })
  return finding
}
const FROM = '.from'
const RETIRED = '.retired'
export const CONVERTING = '.converting'
async function lines(name: string, ahead?: Read): Promise<string[] | null> {
  const read = ahead ?? (await lookThrough(crate, joinPath(await home(), name)))
  return read.kind === 'unread' ? null : read.kind === 'text' ? read.text.split('\n').filter(Boolean) : []
}
async function addLine(name: string, line: string): Promise<void> {
  const had = await lines(name)
  if (had === null) throw new Error(`${name} will not read, so nothing is written over it`)
  if (had.includes(line)) return
  await keepOwn(crate, joinPath(await home(), name), `${[...had, line].join('\n')}\n`)
}
async function listed(path: string): Promise<Entry[]> {
  const tree = await crate('read_tree', { root: path, options: { every: true } }).catch(async (error: unknown) => {
    if (await crate('file_there', { path })) throw error
    return null
  })
  if (tree?.unlisted) throw new Error(`${path} could not be read`)
  return tree?.children ?? []
}
export const keptFolders = async (): Promise<Entry[]> => (await crate('kept_spaces')).folders.map((one) => one.folder)
async function find(ahead: Kept | null): Promise<Found[]> {
  const { folders } = ahead ?? (await crate('kept_spaces'))
  const found = await Promise.all(folders.map(foundIn))
  return found.filter((one) => one !== null)
}
async function foundIn({ folder: one, converting, from }: Kept['folders'][number]): Promise<Found | null> {
  if (converting) return null
  const root = joinPath(one.path, one.name)
  if (!one.children.some((child) => !child.is_dir && child.name === one.name)) {
    await keepOwn(crate, root, '').catch(() => undefined)
  }
  return { name: one.name, path: root, from: await mounted(root, one.path, fromIn(from)) }
}
const fromIn = (read: Read) => (read.kind === 'unread' ? null : read.kind === 'text' ? read.text.trim() : '')
const keptOnes = (found: readonly Found[], retired: readonly string[] | null) => [
  ...found.flatMap(({ from }) => (from ? [from] : [])),
  ...(retired ?? []),
]
export async function keptFrom(): Promise<string[]> {
  const found = await keptSpaces()
  const retired = await lines(RETIRED)
  const odd = found.filter((one) => one.from === null).map((one) => joinPath(folderOf(one.path), FROM))
  if (retired === null) odd.push(RETIRED)
  if (odd.length) throw new Error(`${odd.join(', ')} will not read, so nothing is converted`)
  return keptOnes(found, retired)
}
export async function keptCameFrom(whole = false): Promise<{ root: string; from: string }[]> {
  const found = await keptSpaces()
  if (whole && found.some((one) => one.from === null)) throw new Error('this could not be put back')
  return found.flatMap(({ path: root, from }) => (from ? [{ root, from }] : []))
}
export const keptFolder = (root: string): Pick<Mounted['folder'], 'name' | 'readText' | 'read'> | null =>
  rootAt(root)?.folder ?? null
export async function listedWith(folders: readonly Space[], ahead: Kept | null = null): Promise<Space[]> {
  const found = await keptSpaces(ahead)
  const kept = found.map(({ name, path }) => ({ name, path }))
  const gone = new Set(keptOnes(found, await lines(RETIRED, ahead?.retired)))
  return [...folders.filter((one) => !gone.has(one.path)), ...kept].sort((a, b) =>
    a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1,
  )
}
const work = () => import('./work')
function keptAt(root: string): Mounted {
  const mount = rootAt(root)
  if (!mount) throw new Error(`${root} is not a space kept here`)
  return mount
}
async function handedOver<T>({ root, folder, from }: Mounted, act: (working: string | null) => Promise<T>): Promise<T> {
  const { keepWorking, letGoWorking, workThere } = await work()
  await letGoWorking(folder.name)
  const working = await workThere(folder).catch((error: unknown) => {
    log('warn', `the working folder of ${folder.name} was not found: ${String(error)}`)
    return null
  })
  await folder.retire()
  unmount(root)
  return act(working).catch(async (error: unknown) => {
    await mounted(root, folder.name, from)
    await keepWorking(root)
    throw error
  })
}
const mounting = onePerKey()
async function mounted(root: string, folder: string, from: string | null): Promise<string | null> {
  const mount = await mounting(root, async () => rootAt(root) ?? (await mountInternal(root, folder)))
  if (from || !mount.from) mount.from = from
  return mount.from
}
export function freeName(wanted: string, taken: readonly string[]): string {
  return freeWhole(wanted, (one) => taken.some((name) => same(name, one)))
}
export async function namesTaken(but = ''): Promise<string[]> {
  const there = [...(await crate('list_spaces')), ...(await keptFolders())].map((one) => one.path)
  const held = spacesFrom(stored(SPACES_KEY)).map((one) => one.root)
  return [...there, ...held].filter((path) => !samePath(path, but)).map(nameOf)
}
function wantedName(name: string): string {
  const wanted = safeName(name)
  if (!wanted) throw new Error('that name cannot be used for a space')
  return wanted
}
export async function makeKept(name: string): Promise<Space> {
  const chosen = freeName(wantedName(name), await namesTaken())
  const folder = joinPath(await home(), chosen)
  await crate('create_folder', { path: folder })
  return { name: chosen, path: await mountKept(folder, chosen) }
}
export async function makeHalf(root: string): Promise<void> {
  await crate('create_folder', { path: folderOf(root) })
  await mountKept(folderOf(root), nameOf(root))
}
export async function dropHalf(root: string): Promise<void> {
  await rootAt(root)?.folder.retire()
  unmount(root)
  await crate('delete_folder', { path: folderOf(root) })
}
export async function mountKept(folder: string, name: string, from: string | null = ''): Promise<string> {
  const root = joinPath(folder, name)
  await keepOwn(crate, root, '')
  if (from) {
    await keepOwn(crate, joinPath(folder, FROM), from)
    await crate('delete_own', { path: joinPath(folder, CONVERTING) })
  }
  await mounted(root, folder, from)
  return root
}
export async function renameSpace(from: string, name: string): Promise<Space> {
  const asked = wantedName(name)
  const wanted = HALF_SPACE.test(from) ? freeName(asked, await namesTaken()) : asked
  const old = nameOf(from)
  if (wanted === old) return { name: old, path: from }
  if (!same(old, wanted) && (await namesTaken()).some((one) => same(one, wanted)))
    throw new Error(`there is a space called ${wanted}`)
  if (!rootAt(from)) return crate('rename_space', { from, name: wanted })
  const mount = keptAt(from)
  const was = mount.folder.name
  const folder = joinPath(await home(), wanted)
  const { keepWorking, ownWork } = await work()
  await handedOver(mount, async (working) => {
    const to = working && (await ownWork(mount.folder, folder))
    if (to) await crate('rename_note', { from: working, to })
    await crate('rename_note', { from: was, to: folder }).catch(async (error: unknown) => {
      if (to) await crate('rename_note', { from: to, to: working })
      throw error
    })
  })
  await crate('delete_own', { path: joinPath(folder, old) }).catch(() => undefined)
  const root = await mountKept(folder, wanted, mount.from)
  await keepWorking(root)
  return { name: wanted, path: root }
}
export async function removeKept(root: string, listing?: Listing): Promise<Took<unknown>> {
  const mount = keptAt(root)
  const path = mount.folder.name
  const from = await mounted(root, path, fromIn(await lookThrough(crate, joinPath(path, FROM))))
  if (from === null) throw new Error(`${joinPath(path, FROM)} will not read, so the space stays`)
  if (from) await addLine(RETIRED, from)
  const { carriedFrom } = await work()
  const { gone, working, held } = await handedOver(mount, async (working) => {
    const held = working ? await carriedFrom(mount.folder, working) : {}
    if (!listing || !(await mount.folder.holdsOnly(listing)))
      return { gone: await binned(crate, path, { kind: 'space' }), working, held }
    await crate('delete_folder', { path })
    return { gone: { took: true, now: { kind: 'gone' } } as const, working, held }
  })
  if (working) await clearWorking(working, held)
  return gone
}
export const owedHome = async () => joinPath(await home(), '.work.gone')
async function clearWorking(path: string, held: Listing): Promise<void> {
  const owing = joinPath(await owedHome(), nameOf(path))
  const said = (error: unknown) => log('warn', `the working folder ${path} was not deleted: ${String(error)}`)
  await keepOwn(crate, owing, JSON.stringify(held)).catch(said)
  try {
    const { withLitter } = await work()
    if (await crate('path_taken', { path }))
      await binned(crate, path, { kind: 'space', held: await withLitter(path, held) })
    await crate('delete_own', { path: owing })
  } catch (error) {
    said(error)
  }
}
export async function clearOwed(): Promise<void> {
  const owed = await listed(await owedHome())
  if (!owed.length) return
  await keptSpaces()
  const { WORK, workThere } = await work()
  const kept = await Promise.all(mounts().map((one) => workThere(one.folder)))
  for (const one of owed) {
    if (one.is_dir) {
      await crate('delete_folder', { path: one.path })
      continue
    }
    const path = joinPath(joinPath(await home(), WORK), one.name)
    const read = await lookThrough(crate, one.path)
    const held = read.kind === 'text' ? parsed(read.text) : null
    if (kept.includes(path)) await crate('delete_own', { path: one.path })
    else await clearWorking(path, isRecord(held) ? (held as Listing) : {})
  }
}
