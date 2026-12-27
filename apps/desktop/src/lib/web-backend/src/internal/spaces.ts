import { type Entry, mustTake, type Took } from '@orden/contracts'
import { freeName as freeWhole } from '@orden/markdown/paths'
import { invoke as crate } from '../../../crate/src/api'
import {
  folderOf,
  joinPath,
  keepOwn,
  KEPT_HOME,
  lookThrough,
  nameOf,
  platform,
  readDisk,
  safeName,
} from '../../../platform/src/api'
import type { Listing } from '../web/store'
import { type Mounted, rootAt } from './roots'

interface Space {
  name: string
  path: string
}
export const foldsCase = () => ['windows', 'macos', 'ios', ''].includes(platform())
const spelled = (name: string) => (foldsCase() ? name.normalize('NFC').toLowerCase() : name.normalize('NFC'))
const same = (one: string, other: string) => spelled(one) === spelled(other)
async function home(): Promise<string> {
  return joinPath(await crate('spaces_root'), KEPT_HOME)
}
let finding: Promise<Space[]> | null = null
export function keptSpaces(): Promise<Space[]> {
  finding ??= find().finally(() => {
    finding = null
  })
  return finding
}
const fromOf = new Map<string, string>()
const fromUnread = new Set<string>()
const FROM = '.from'
const RETIRED = '.retired'
export const CONVERTING = '.converting'
async function lines(name: string): Promise<string[] | null> {
  const read = await lookThrough(crate, joinPath(await home(), name))
  return read.kind === 'unread' ? null : read.kind === 'text' ? read.text.split('\n').filter(Boolean) : []
}
async function addLine(name: string, line: string): Promise<void> {
  const had = await lines(name)
  if (had === null) throw new Error(`${name} will not read, so nothing is written over it`)
  if (had.includes(line)) return
  await keepOwn(crate, joinPath(await home(), name), `${[...had, line].join('\n')}\n`)
}
export async function keptFolders(): Promise<Entry[]> {
  const path = await home()
  const tree = await crate('read_tree', { root: path, options: { every: true } }).catch(async (error: unknown) => {
    if (await crate('file_there', { path })) throw error
    return null
  })
  if (tree?.unlisted) throw new Error(`${path} could not be read`)
  return (tree?.children ?? []).filter((one) => one.is_dir)
}
async function find(): Promise<Space[]> {
  const folders = await keptFolders()
  const out: Space[] = []
  fromUnread.clear()
  for (const one of folders) {
    const converting = joinPath(one.path, CONVERTING)
    if ((await readDisk('file_stamp', { path: converting }, crate)).kind !== 'gone') continue
    const root = joinPath(one.path, one.name)
    if (!one.children.some((child) => !child.is_dir && child.name === one.name)) {
      await keepOwn(crate, root, '').catch(() => undefined)
    }
    await mounted(root, one.path)
    const was = await lookThrough(crate, joinPath(one.path, FROM))
    if (was.kind === 'text' && was.text.trim()) fromOf.set(root, was.text.trim())
    if (was.kind === 'unread') fromUnread.add(root)
    out.push({ name: one.name, path: root })
  }
  return out
}
const keptOnes = (retired: readonly string[]) => [...fromOf.values(), ...retired]
export async function keptFrom(): Promise<string[]> {
  await keptSpaces()
  const retired = await lines(RETIRED)
  const odd = [...fromUnread].map((root) => joinPath(folderOf(root), FROM))
  if (retired === null) odd.push(RETIRED)
  if (odd.length) throw new Error(`${odd.join(', ')} will not read, so nothing is converted`)
  return keptOnes(retired ?? [])
}
export async function keptCameFrom(): Promise<{ root: string; from: string }[]> {
  await keptSpaces()
  return [...fromOf].map(([root, from]) => ({ root, from }))
}
export const keptFolder = (root: string): Pick<Mounted['folder'], 'name' | 'readText' | 'read'> | null =>
  rootAt(root)?.folder ?? null
export async function listedWith(folders: readonly Space[]): Promise<Space[]> {
  const kept = await keptSpaces()
  const gone = new Set(keptOnes((await lines(RETIRED)) ?? []))
  return [...folders.filter((one) => !gone.has(one.path)), ...kept].sort((a, b) =>
    a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1,
  )
}
const letGo = new Map<string, () => void>()
const work = () => import('./work')
function keptAt(root: string): Mounted {
  const mount = rootAt(root)
  if (!mount) throw new Error(`${root} is not a space kept here`)
  return mount
}
async function handedOver<T>({ root, folder }: Mounted, act: () => Promise<T>): Promise<T> {
  await (await work()).letGoWorking(folder.name)
  await folder.retire()
  letGo.get(root)?.()
  letGo.delete(root)
  return act().catch(async (error: unknown) => {
    await mounted(root, folder.name)
    await (await work()).keepWorking(root)
    throw error
  })
}
async function mounted(root: string, folder: string) {
  if (rootAt(root)) return
  const { mountInternal } = await import('./mount')
  letGo.set(root, await mountInternal(root, folder, { foldsCase: foldsCase() }))
}
export function freeName(wanted: string, taken: readonly string[]): string {
  return freeWhole(wanted, (one) => taken.some((name) => same(name, one)))
}
async function names(): Promise<string[]> {
  const folders = await crate('list_spaces')
  return [...folders, ...(await keptFolders())].map((one) => one.name)
}
function wantedName(name: string): string {
  const wanted = safeName(name)
  if (!wanted) throw new Error('that name cannot be used for a space')
  return wanted
}
export async function makeKept(name: string): Promise<Space> {
  const chosen = freeName(wantedName(name), await names())
  const folder = joinPath(await home(), chosen)
  await crate('create_folder', { path: folder })
  return { name: chosen, path: await mountKept(folder, chosen) }
}
export async function mountKept(folder: string, name: string, from?: string): Promise<string> {
  const root = joinPath(folder, name)
  await keepOwn(crate, root, '')
  if (from) {
    await keepOwn(crate, joinPath(folder, FROM), from)
    await crate('delete_own', { path: joinPath(folder, CONVERTING) })
    fromOf.set(root, from)
  }
  await mounted(root, folder)
  return root
}
export async function renameKept(from: string, name: string): Promise<Space> {
  const mount = keptAt(from)
  const wanted = wantedName(name)
  const was = mount.folder.name
  const old = nameOf(was)
  if (wanted === old) return { name: old, path: from }
  if (!same(old, wanted) && (await names()).some((one) => same(one, wanted)))
    throw new Error(`there is a space called ${wanted}`)
  const folder = joinPath(await home(), wanted)
  const { keepWorking, movedWorking } = await work()
  const worked = await handedOver(mount, async () => {
    const went = await movedWorking(was, folder)
    await crate('rename_note', { from: was, to: folder }).catch(async (error: unknown) => {
      if (went) await movedWorking(folder, was)
      throw error
    })
    return went
  })
  await crate('delete_own', { path: joinPath(folder, old) }).catch(() => undefined)
  const root = await mountKept(folder, wanted, fromOf.get(from))
  fromOf.delete(from)
  if (worked) await keepWorking(root)
  return { name: wanted, path: root }
}
export async function removeKept(root: string, listing?: Listing): Promise<Took<unknown>> {
  const mount = keptAt(root)
  const path = mount.folder.name
  const was = fromOf.get(root)
  if (was) await addLine(RETIRED, was)
  const gone = await handedOver(mount, async (): Promise<Took<unknown>> => {
    if (!listing || !(await mount.folder.holdsOnly(listing)))
      return mustTake(path, await crate('trash_item', { path, kind: 'space' }))
    await crate('delete_folder', { path })
    return { took: true, now: { kind: 'gone' } }
  })
  fromOf.delete(root)
  await (await work()).letGoWorking(path, 'gone')
  return gone
}
