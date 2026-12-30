import { freePath } from '@orden/markdown/paths'
import type { Entry } from '@orden/contracts'
import { bodyFor } from '@orden/markdown/note-name'
import { holderOf, paperOf } from '@orden/markdown/pages'
import {
  filesOnDisk,
  holdWhenFree,
  insideOnly,
  invoke,
  isDesktop,
  isMarkdownPath,
  joinPath,
  KEPT_HOME,
  log,
  nameOf,
  nameOnDisk,
  quietly,
  sha256,
  shownName,
  within,
  writeStaged,
} from '../../platform/src/api'
import { broughtLinks, pathsAs } from '../../link-index/src/late'
import { canWriteAt } from '../../sharing/src/api'
import { reasonOf } from '../../ui-kit/src/api'
import { type Space, workspace } from '../../workspace/src/api'
import { nameKey } from './names'
import type { Planned, Trouble } from './plan'
import { baseFollowed, basesFollowed, canvasFollowed, isBase, isCanvas } from './rewrite'
import { troubleOf } from './trouble'
import { verified } from './verify'

export const UNWRITABLE = 'That import could not be written.'
const ESCAPING = 'That import would have landed outside its folder, so nothing was written.'
const STAGE = '.import.orden.tmp'
export interface Telling {
  onLanded?: (file: Planned) => void
  onFailed: (trouble: Trouble) => void
  stopped?: () => boolean
}
export async function importFolder(
  files: readonly Planned[],
  root: string,
  wanted: string,
  told: Telling,
): Promise<string | null> {
  if (!canWriteAt(root)) throw new Error(UNWRITABLE)
  return staged(joinPath(root, STAGE), async (stage) => {
    const named = writeable(root)
    const name = await workspace.freeNameOnDisk(root, named(wanted))
    const placed = placedIn(files, name, await filesIn(root), named)
    const landed = await written(placed, stage, told)
    if (told.stopped?.()) return null
    if (!landed.length) throw new Error(UNWRITABLE)
    const path = joinPath(root, name)
    await invoke('rename_note', { from: stage, to: path })
    workspace.undone.record({ kind: 'import', path, folder: true })
    for (const file of landed)
      if (file.kind === 'file' && file.pages) await workspace.pageNoteForPdf(joinPath(path, file.path))
    await arrived([path], 'folder')
    return path
  })
}
export async function arrived(paths: string[], kind: 'file' | 'folder'): Promise<void> {
  for (const path of paths) await workspace.fileCame(path, kind, null)
  await workspace.loadTree()
  const { sync } = await import('../../sync-store/src/api')
  sync.nudge({ paths })
}
export async function importSpace(
  placed: (named: Named) => readonly Planned[],
  wanted: string,
  told: Telling,
  mark: readonly Planned[] = [],
): Promise<{ space: Space; landed: Planned[]; named: Named } | null> {
  return staged(await spaceStage(), async (stage) => {
    const named = writeable(stage)
    const files = placed(named)
    await invoke('create_folder', { path: stage })
    await written(mark, stage, { onFailed: told.onFailed })
    const landed = await written(files, stage, told)
    if (told.stopped?.()) return null
    if (files.length && !landed.length) throw new Error(UNWRITABLE)
    const space = await workspace.addSpace(wanted, stage, (error) => {
      throw error
    })
    if (!space) throw new Error(UNWRITABLE)
    return { space, landed, named }
  })
}
const spaceStage = async () =>
  joinPath((await invoke('spaces_root')).replace(/^\/$/, ''), isDesktop ? `${KEPT_HOME}/${STAGE}/${STAGE}` : STAGE)
async function staged<T>(stage: string, make: (stage: string) => Promise<T>): Promise<T> {
  const freed = await holdWhenFree('orden:import')
  const cleared = (path: string) => invoke('delete_folder', { path })
  try {
    const inSpaces = workspace.spaces.filter(({ root }) => canWriteAt(root)).map(({ root }) => joinPath(root, STAGE))
    for (const path of [await spaceStage(), ...inSpaces]) await cleared(path).catch(quietly)
    await cleared(stage)
    return await make(stage)
  } catch (error) {
    throw error instanceof Error ? error : new Error(reasonOf(error), { cause: error })
  } finally {
    await cleared(stage).catch(quietly)
    freed?.()
  }
}
async function written(files: readonly Planned[], home: string, told: Telling): Promise<Planned[]> {
  const going = judged(files, home)
  const landed: Planned[] = []
  for (const file of going) {
    if (told.stopped?.()) break
    const wanted = joinPath(home, file.path)
    const why = await put(file, wanted).catch((error: unknown) =>
      troubleOf(troubleOf(error, file.path, 'Could not be written.'), wanted),
    )
    if (why) told.onFailed({ path: file.path, why })
    else {
      landed.push(file)
      told.onLanded?.(file)
    }
  }
  return landed
}
async function put(file: Planned, wanted: string): Promise<string | null> {
  const bytes = file.kind === 'note' ? new TextEncoder().encode(file.text) : await file.bytes()
  const path = await writeStaged(wanted, file.kind === 'note' ? file.text : bytes)
  if (path === null) return 'Could not be written.'
  if (file.times)
    await invoke('set_file_times', { path, ...file.times }).catch((error: unknown) => {
      log('warn', `import: ${path} keeps the time it was written, not its own: ${String(error)}`)
    })
  return verified(path, await sha256(bytes), file.times)
}
function judged(files: readonly Planned[], home: string): Planned[] {
  return files.map((file) => {
    const inside = insideOnly(/^[A-Za-z]:[^/]/.test(file.path) ? `./${file.path}` : file.path, home)
    if (inside === null) {
      log('error', `import: ${file.path} is not a path inside its folder, so nothing was written`)
      throw new Error(ESCAPING)
    }
    return { ...file, path: inside }
  })
}
async function filesIn(root: string): Promise<string[]> {
  const tree = await invoke('read_tree', { root, options: {} }).catch(quietly)
  const files: string[] = []
  const walk = (entry: Entry) => {
    for (const child of entry.children) {
      if (child.is_dir) walk(child)
      else files.push((within(root, child.path) ?? child.path).replace(/\\/g, '/'))
    }
  }
  if (tree) walk(tree)
  return files
}
export type Named = (path: string) => string
export const writeable = (root: string): Named =>
  filesOnDisk(root) ? (path) => path.split('/').map(nameOnDisk).join('/') : (path) => path
function placesOf(files: readonly { path: string }[], named: Named): string[] {
  const held = new Set<string>()
  const placed = new Map<string, string>()
  const place = ({ path }: { path: string }) => {
    const holder = holderOf(path)
    const note = holder === null ? undefined : placed.get(holder)
    const wanted = note === undefined ? named(path) : paperOf(note)
    const free = freePath(wanted, (one) => held.has(nameKey(one)))
    held.add(nameKey(free))
    placed.set(path, free)
  }
  const coming = new Set(files.map(({ path }) => path))
  const isPaper = ({ path }: { path: string }) => coming.has(holderOf(path) ?? '')
  files.filter((file) => !isPaper(file)).forEach(place)
  files.filter(isPaper).forEach(place)
  return files.map(({ path }) => placed.get(path) ?? path)
}
export function placedIn(files: readonly Planned[], folder: string, there: readonly string[], named: Named): Planned[] {
  const places = placesOf(files, named)
  const moved = new Map(files.map(({ path }, at) => [path, places[at] ?? path]))
  const whole = (path: string) => (folder ? `${folder}/${path}` : path)
  const landed = new Map([...moved].map(([was, now]) => [was, whole(now)]))
  const stepped = (path: string) => moved.get(path) ?? named(path)
  const renamed = (path: string) => stepped(path) !== path
  const inPlan = pathsAs(files.map((file) => file.path))
  const inSpace = pathsAs([...there, ...landed.values()])
  return files.map((file, at) => {
    const was = file.path
    const path = places[at] ?? was
    if (file.kind === 'file') {
      if (isCanvas(was)) return { ...file, path, bytes: async () => canvasFollowed(await file.bytes(), moved, folder) }
      if (isBase(was)) return { ...file, path, bytes: async () => baseFollowed(await file.bytes(), folder, stepped) }
      return { ...file, path }
    }
    const linked = broughtLinks(file.text, { was, now: whole(path), there: inPlan, here: inSpace, landed, renamed })
    const text = basesFollowed(linked, folder, stepped)
    return { ...file, path, text: isMarkdownPath(path) ? bodyFor(shownName(nameOf(path)), text) : text }
  })
}
