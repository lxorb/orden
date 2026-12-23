import { freeName as freeWhole } from '@orden/markdown/paths'
import { invoke as crate } from '../../../crate/src/api'
import { absurd } from '@orden/contracts'
import {
  folderOf,
  joinPath,
  KEPT_HOME,
  lookThrough,
  nameOf,
  platform,
  readDisk,
  safeName,
} from '../../../platform/src/api'
import { mountOf } from './roots'

interface Space {
  name: string
  path: string
}
interface Listed {
  name: string
  path: string
  is_dir: boolean
  children?: Listed[]
}
export const foldsCase = () => ['windows', 'macos', 'ios', ''].includes(platform())
const spelled = (name: string) => (foldsCase() ? name.normalize('NFC').toLowerCase() : name.normalize('NFC'))
const same = (one: string, other: string) => spelled(one) === spelled(other)
async function home(): Promise<string> {
  return joinPath(await crate<string>('spaces_root'), KEPT_HOME)
}
const rootIn = (folder: string, name: string) => joinPath(folder, name)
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
  const path = joinPath(await home(), name)
  const read = await lookThrough(crate, path)
  switch (read.kind) {
    case 'text':
      return read.text.split('\n').filter(Boolean)
    case 'gone':
      return []
    case 'unread':
      return null
    default:
      return absurd(read)
  }
}
async function addLine(name: string, line: string): Promise<void> {
  const had = await lines(name)
  if (had === null) throw new Error(`${name} will not read, so nothing is written over it`)
  if (had.includes(line)) return
  await crate('write_note', {
    path: joinPath(await home(), name),
    content: `${[...had, line].join('\n')}\n`,
  })
}
export async function keptFolders(): Promise<Listed[]> {
  const path = await home()
  const tree = await crate<Listed>('read_tree', { root: path, options: { every: true } }).catch(
    async (error: unknown) => {
      if (await crate<boolean>('file_there', { path })) throw error
      return null
    },
  )
  return (tree?.children ?? []).filter((one) => one.is_dir)
}
async function find(): Promise<Space[]> {
  const folders = await keptFolders()
  const out: Space[] = []
  fromUnread.clear()
  for (const one of folders) {
    const converting = joinPath(one.path, CONVERTING)
    if ((await readDisk('file_stamp', { path: converting }, crate)).kind !== 'gone') continue
    const root = rootIn(one.path, one.name)
    if (!one.children?.some((child) => !child.is_dir && child.name === one.name)) {
      await crate('write_note', { path: root, content: '' }).catch(() => undefined)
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
export function keptFolder(root: string): {
  name: string
  readText(path: string): Promise<string | null>
  read(path: string): Promise<Uint8Array | null>
} | null {
  const found = mountOf(root)
  return found && !found.inside ? found.mount.folder : null
}
export async function listedWith(folders: readonly Space[]): Promise<Space[]> {
  const kept = await keptSpaces()
  const gone = new Set(keptOnes((await lines(RETIRED)) ?? []))
  return [...folders.filter((one) => !gone.has(one.path)), ...kept].sort((a, b) =>
    a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1,
  )
}
const letGo = new Map<string, () => void>()
function unmount(root: string) {
  letGo.get(root)?.()
  letGo.delete(root)
}
const work = () => import('./work')
async function mounted(root: string, folder: string) {
  if (mountOf(root)?.mount.root === root) return
  const { mountInternal } = await import('./mount')
  letGo.set(root, await mountInternal(root, folder, { foldsCase: foldsCase() }))
}
export function freeName(wanted: string, taken: readonly string[]): string {
  return freeWhole(wanted, (one) => taken.some((name) => same(name, one)))
}
async function names(): Promise<string[]> {
  const folders = await crate<Space[]>('list_spaces')
  return [...folders, ...(await keptSpaces())].map((one) => one.name)
}
export async function makeKept(name: string): Promise<Space> {
  const wanted = safeName(name)
  if (!wanted) throw new Error('that name cannot be used for a space')
  const chosen = freeName(wanted, await names())
  const folder = joinPath(await home(), chosen)
  await crate('create_folder', { path: folder })
  return { name: chosen, path: await mountKept(folder, chosen) }
}
export async function mountKept(folder: string, name: string, from?: string): Promise<string> {
  const root = rootIn(folder, name)
  await crate('write_note', { path: root, content: '' })
  if (from) {
    await crate('write_note', { path: joinPath(folder, FROM), content: from })
    fromOf.set(root, from)
  }
  await mounted(root, folder)
  return root
}
export async function renameKept(from: string, name: string): Promise<Space> {
  const found = mountOf(from)
  if (!found || found.inside) throw new Error(`${from} is not a space kept here`)
  const wanted = safeName(name)
  if (!wanted) throw new Error('that name cannot be used for a space')
  const was = found.mount.folder.name
  const old = nameOf(was)
  if (wanted === old) return { name: old, path: from }
  const others = (await names()).filter((one) => !same(one, old))
  if (others.some((one) => same(one, wanted))) throw new Error(`there is a space called ${wanted}`)
  const folder = joinPath(await home(), wanted)
  await (await work()).letGoWorking(was)
  await found.mount.folder.retire()
  unmount(found.mount.root)
  try {
    await crate('rename_note', { from: was, to: folder })
  } catch (error) {
    await mounted(found.mount.root, was)
    throw error
  }
  await crate('delete_note', { path: rootIn(folder, old) }).catch(() => undefined)
  const root = rootIn(folder, wanted)
  await crate('write_note', { path: root, content: '' })
  await mounted(root, folder)
  await (await work()).movedWorking(was, folder, root)
  const madeOf = fromOf.get(from)
  fromOf.delete(from)
  if (madeOf) fromOf.set(root, madeOf)
  return { name: wanted, path: root }
}
export async function removeKept(root: string, forGood: boolean): Promise<unknown> {
  const found = mountOf(root)
  if (!found || found.inside) throw new Error(`${root} is not a space kept here`)
  const folder = found.mount.folder.name
  const was = fromOf.get(root)
  if (was && (await lines(RETIRED)) === null) throw new Error(`${RETIRED} will not read, so nothing is written over it`)
  if (was) await addLine(RETIRED, was)
  await (await work()).letGoWorking(folder)
  await found.mount.folder.retire()
  unmount(root)
  try {
    const gone = await (forGood
      ? crate('delete_folder', { path: folder })
      : crate('trash_item', { path: folder, kind: 'space' }))
    fromOf.delete(root)
    await (await work()).letGoWorking(folder, 'gone')
    return gone
  } catch (error) {
    await mounted(root, folder)
    throw error
  }
}
