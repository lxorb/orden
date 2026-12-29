import { freePath } from '@orden/markdown/paths'
import type { Entry } from '@orden/contracts'
import { bodyFor } from '@orden/markdown/note-name'
import {
  fileHash,
  filesOnDisk,
  insideOnly,
  invoke,
  isMarkdownPath,
  joinPath,
  log,
  nameOf,
  nameOnDisk,
  onDisk,
  quietly,
  samePath,
  sha256,
  shownName,
  takenOnDisk,
} from '../../platform/src/api'
import { holderOf, pairOf, paperOf } from '@orden/markdown/pages'
import type { FileAction } from '../../file-undo/src/api'
import { workspace } from '../../workspace/src/api'
import { writeFresh, writeNewNote } from '../../file-writes/src/api'
import { nameKey } from './names'
import type { ImportPlan, Planned, Trouble } from './plan'
import { hashesOf } from './verify'
import { troubleOf } from './trouble'
import type { Times } from './sources'
import { baseFollowed, basesFollowed, canvasFollowed, isBase, isCanvas } from './rewrite'
import { broughtLinks, pathsAs } from '../../link-index/src/late'

type Files = Pick<ImportPlan, 'files'>
export interface ImportTarget {
  root: string
  folder: string
}
export interface Landed {
  from: string
  file: Planned
  path: string
  wrote: string[] | undefined
}
export type Imported = Extract<FileAction, { kind: 'import' }>
export interface Writing {
  onStart?: (mine: Imported) => void
  onLanded?: (one: Landed) => void
  onFailed?: (trouble: Trouble) => void
  stopped?: () => boolean
}
export async function applyImport(plan: Files, target: ImportTarget, options: Writing = {}): Promise<Landed[]> {
  const { canWriteAt } = await import('../../sharing/src/api')
  const into = target.folder ? joinPath(target.root, target.folder) : target.root
  if (!canWriteAt(into)) throw new Error(UNWRITABLE)
  const { files, standing } = await placedOnDisk(plan, target)
  const landed: Landed[] = []
  const mine: Imported = { kind: 'import', paths: [], wrote: {} }
  options.onStart?.(mine)
  try {
    for (const [at, file] of files.entries()) {
      if (options.stopped?.()) break
      const from = plan.files[at]?.path ?? file.path
      const there = standing.get(file)
      const wanted = joinPath(target.root, file.path)
      try {
        const path = there ?? (await made(mine, await inHand(file), wanted))
        const one = { from, file, path, wrote: mine.wrote[path] }
        landed.push(one)
        options.onLanded?.(one)
      } catch (error) {
        if (!options.onFailed) throw error
        const why = troubleOf(troubleOf(error, from, 'Could not be written.'), wanted)
        options.onFailed({ path: file.path, why })
      }
    }
  } finally {
    const fresh = landed.filter((one) => one.wrote).map((one) => one.path)
    if (mine.paths.length) await told(fresh, mine)
  }
  return landed
}
const untitled = (file: Planned): Planned =>
  file.kind === 'note' && isMarkdownPath(file.path)
    ? { ...file, text: bodyFor(shownName(nameOf(file.path)), file.text) }
    : file
const stamped = (path: string, { modified, created }: Times) =>
  invoke('set_file_times', { path, modified, created }).catch((error: unknown) => {
    log('warn', `import: ${path} keeps the time it was written, not its own: ${String(error)}`)
  })
async function inHand(file: Planned): Promise<Planned> {
  if (file.kind === 'note') return file
  const bytes = await file.bytes()
  return { ...file, bytes: () => Promise.resolve(bytes) }
}
async function made(mine: Imported, file: Planned, wanted: string): Promise<string> {
  const hashes = await hashesOf(file)
  const path =
    file.kind === 'note' ? await writeNewNote(wanted, file.text) : await writeFresh(wanted, await file.bytes())
  if (file.times) await stamped(path, file.times)
  return claimed(mine, file, path, hashes)
}
async function claimed(mine: Imported, file: Planned, made: string, hashes: string[]): Promise<string> {
  mine.wrote[made] = hashes
  mine.paths.push(made)
  if (file.kind === 'note' || !file.pages) return made
  const beside = holderOf(made) ?? made.replace(/\.pdf$/i, '.pages')
  const stood = (await onDisk(beside)) !== 'gone'
  const note = await workspace.pageNoteForPdf(made)
  if (!note) return made
  const paper = paperOf(note)
  const own = stood && note === beside ? paper : note
  mine.wrote[note] = own === note ? [await sha256(new Uint8Array(await invoke('read_file', { path: note })))] : []
  mine.wrote[paper] = hashes
  mine.paths = [...mine.paths.filter((path) => path !== made), own]
  return note
}
async function told(paths: string[], mine: Imported) {
  workspace.undone.record(mine)
  for (const path of paths) await workspace.fileCame(path, 'file', null)
  await workspace.loadTree()
  const { sync } = await import('../../sync-store/src/api')
  sync.nudge({ paths })
}
function judged(files: readonly Planned[], root: string): Planned[] {
  return files.map((file) => {
    const inside = insideOnly(/^[A-Za-z]:[^/]/.test(file.path) ? `./${file.path}` : file.path, root)
    if (inside === null) {
      log('error', `import: ${file.path} is not a path inside a space, so nothing was written`)
      throw new Error(ESCAPING)
    }
    return { ...file, path: inside }
  })
}
export const UNWRITABLE = 'That import could not be written.'
const ESCAPING = 'That import would have landed outside the space, so nothing was written.'
const AT_ONCE = 32
interface Placed {
  files: Planned[]
  standing: ReadonlyMap<Planned, string>
}
async function placedOnDisk(plan: Files, target: ImportTarget): Promise<Placed> {
  const at = (path: string) => joinPath(target.root, path)
  const taken = await takenIn(target)
  const asked = new Map<string, Promise<boolean>>()
  const there = (path: string) => {
    const known = asked.get(path) ?? takenOnDisk(at(path))
    asked.set(path, known)
    return known
  }
  let mine: ReadonlySet<string> | null = null
  for (;;) {
    const stamped = restamped(plan, taken, target.folder, mine, filesOnDisk(target.root))
    const files = judged(stamped, target.root).map(untitled)
    const coming = new Set(files.map((file) => nameKey(file.path)))
    const standing = new Map<Planned, string>()
    const strangers: string[] = []
    const looked = async (file: Planned) => {
      const pair = pairOf(file.path)
      const held = await there(file.path)
      if (mine === null || mine.has(nameKey(file.path))) {
        const same = await standsAt(file, at(file.path), held)
        if (same) return void standing.set(file, same)
      }
      if (held || (pair !== null && !coming.has(nameKey(pair)) && (await there(pair)))) strangers.push(file.path)
    }
    for (let from = 0; from < files.length; from += AT_ONCE) {
      const some = files.slice(from, from + AT_ONCE)
      await Promise.all(some.filter(({ kind }) => kind === 'note').map(looked))
      for (const file of some) if (file.kind === 'file') await looked(file)
    }
    const settled = !taken.size || standing.size === mine?.size
    if (!strangers.length && settled) return { files, standing }
    for (const path of strangers) taken.add(path)
    mine = new Set([...standing.keys()].map((file) => nameKey(file.path)))
  }
}
async function standsAt(file: Planned, path: string, held: boolean): Promise<string | null> {
  const holds = async (at: string) => (await hashesOf(file)).includes(await fileHash(at))
  if (file.kind === 'file' && file.pages) {
    const note = path.replace(/\.pdf$/i, '.pages')
    if ((await onDisk(note)) === 'there' && (await holds(paperOf(note)).catch(quietly))) return note
  }
  return held && (await holds(path).catch(quietly)) ? path : null
}
async function takenIn(target: ImportTarget): Promise<Set<string>> {
  const taken = new Set<string>()
  const root = target.root
  const open = workspace.activeSpace?.root
  const files = open !== undefined && samePath(open, root) ? workspace.files : await filesIn(root)
  for (const entry of files) {
    if (!entry.path.startsWith(root)) continue
    taken.add(
      entry.path
        .slice(root.length)
        .replace(/^[\\/]+/, '')
        .replace(/\\/g, '/'),
    )
  }
  return taken
}
async function filesIn(root: string): Promise<Entry[]> {
  const options = workspace.treeOptions
  const tree = await invoke('read_tree', { root, options }).catch(quietly)
  const files: Entry[] = []
  const walk = (entry: Entry) => {
    for (const child of entry.children) {
      if (child.is_dir) walk(child)
      else files.push(child)
    }
  }
  if (tree) walk(tree)
  return files
}
export function restamped(
  plan: Files,
  taken: ReadonlySet<string>,
  folder: string,
  mine: ReadonlySet<string> | null = new Set(),
  disk = false,
): Planned[] {
  const under = folder.replace(/^\/+|\/+$/g, '')
  const ours = (path: string) => mine === null || mine.has(nameKey(path))
  const there = new Set([...taken].filter((path) => !ours(path)).map(nameKey))
  const held = new Set(there)
  const moved = new Map<string, string>()
  const placed = new Map<Planned, string>()
  const named = (path: string) => (disk ? path.split('/').map(nameOnDisk) : path.split('/'))
  const inside = (path: string) => [under, named(path).join('/')].filter(Boolean).join('/')
  const clashes = (candidate: string) => {
    const other = pairOf(candidate)
    return held.has(nameKey(candidate)) || (other !== null && there.has(nameKey(other)))
  }
  const filled = new Set<string>()
  for (const file of plan.files) {
    const parts = file.path.split('/').slice(0, -1)
    parts.forEach((_, at) => filled.add(nameKey(parts.slice(0, at + 1).join('/'))))
  }
  const holds = (folder: string) => {
    const key = `${nameKey(folder)}/`
    return [...held].some((one) => one.startsWith(key))
  }
  const folders = new Map<string, string>()
  const into = (path: string) => {
    const parts = path.split('/')
    for (let at = parts.length - 1; at > 0; at -= 1) {
      const folder = folders.get(nameKey(parts.slice(0, at).join('/')))
      if (folder !== undefined) return [folder, ...parts.slice(at)].join('/')
    }
    return path
  }
  const notes = new Map<Planned, string>()
  const folderNotes = plan.files
    .filter((file) => file.kind === 'note' && filled.has(nameKey(file.path.replace(/\.md$/i, ''))))
    .sort((one, two) => one.path.split('/').length - two.path.split('/').length)
  for (const file of folderNotes) {
    const wanted = into(inside(file.path))
    const free = freePath(
      wanted,
      (candidate) => clashes(candidate) || (!ours(candidate) && holds(candidate.replace(/\.md$/i, ''))),
    )
    held.add(nameKey(free))
    notes.set(file, free)
    folders.set(nameKey(inside(file.path).replace(/\.md$/i, '')), free.replace(/\.md$/i, ''))
  }
  const coming = new Set(plan.files.map((file) => nameKey(file.path)))
  const following = (file: Planned) => {
    const holder = holderOf(file.path)
    return holder !== null && coming.has(nameKey(holder))
  }
  const landedAt = new Map<string, string>()
  for (const file of [...plan.files.filter((one) => !following(one)), ...plan.files.filter(following)]) {
    const wanted = inside(file.path)
    const holder = holderOf(file.path)
    const note = holder === null ? undefined : landedAt.get(nameKey(holder))
    const free = notes.get(file) ?? freePath(note === undefined ? into(wanted) : paperOf(note), clashes)
    held.add(nameKey(free))
    landedAt.set(nameKey(file.path), free)
    const now = under ? free.slice(under.length + 1) : free
    if (now !== file.path) moved.set(file.path, now)
    placed.set(file, free)
  }
  const stepped = (path: string) => {
    const now = path
      ? (landedAt.get(nameKey(path)) ?? folders.get(nameKey(inside(path))) ?? into(inside(path)))
      : inside(path)
    return under ? now.slice(under.length + 1) : now
  }
  const inPlan = pathsAs(plan.files.map((file) => file.path))
  const inSpace = pathsAs([...taken, ...placed.values()])
  const landed = new Map(plan.files.map((file) => [file.path, placed.get(file) ?? file.path]))
  const renamed = (path: string) => moved.has(path)
  return plan.files.map((file) => {
    const was = file.path
    const now = placed.get(file) ?? was
    if (file.kind === 'file') {
      const follow = !(moved.size || under)
        ? null
        : isCanvas(was)
          ? (bytes: Uint8Array) => canvasFollowed(bytes, moved, under)
          : isBase(was)
            ? (bytes: Uint8Array) => baseFollowed(bytes, under, stepped)
            : null
      return { ...file, path: now, ...(follow ? { bytes: async () => follow(await file.bytes()) } : {}) }
    }
    const linked =
      moved.size || under || taken.size
        ? broughtLinks(file.text, { was, now, there: inPlan, here: inSpace, landed, renamed })
        : file.text
    const text = moved.size || under ? basesFollowed(linked, under, stepped) : linked
    return { ...file, path: now, text }
  })
}
