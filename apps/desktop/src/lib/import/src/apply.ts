import { freePath } from '@orden/markdown/paths'
import type { Entry } from '@orden/contracts'
import { bodyFor } from '@orden/markdown/note-name'
import {
  insideOnly,
  invoke,
  isMarkdownPath,
  log,
  nameOf,
  onDisk,
  joinPath,
  samePath,
  sha256,
  shownName,
} from '../../platform/src/api'
import { holderOf, pairOf, paperOf } from '@orden/markdown/pages'
import { workspace } from '../../workspace/src/api'
import { writeFresh, writeNewNote } from '../../file-writes/src/api'
import { nameKey } from './names'
import type { ImportPlan, Planned, Trouble } from './plan'
import { sameAs } from './verify'
import { troubleOf } from './trouble'
import type { Times } from './sources'
import { baseFollowed, basesFollowed, calledBy, canvasFollowed, isBase, isCanvas, linksFollowed } from './rewrite'

type Files = Pick<ImportPlan, 'files'>
export interface ImportTarget {
  root: string
  folder: string
}
export interface Landed {
  from: string
  file: Planned
  path: string
  fresh: boolean
}
export interface Writing {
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
  const wrote: Record<string, string> = {}
  try {
    for (const [at, file] of files.entries()) {
      if (options.stopped?.()) break
      const from = plan.files[at]?.path ?? file.path
      const there = standing.get(file)
      const wanted = joinPath(target.root, file.path)
      try {
        const made =
          there ?? (file.kind === 'note' ? await writeNewNote(wanted, file.text) : await writeFresh(wanted, file.bytes))
        if (file.kind === 'note' && !there) wrote[made] = await sha256(file.text)
        if (file.times && !there) await stamped(made, file.times)
        const path = file.kind === 'file' && file.pages ? ((await workspace.pageNoteForPdf(made)) ?? made) : made
        const one = { from, file, path, fresh: !there }
        landed.push(one)
        options.onLanded?.(one)
      } catch (error) {
        if (!options.onFailed) throw error
        options.onFailed({ path: file.path, why: troubleOf(error, wanted, 'Could not be written.') })
      }
    }
  } finally {
    const fresh = landed.filter((one) => one.fresh).map((one) => one.path)
    if (fresh.length) await told(fresh, wrote)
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
async function told(paths: string[], wrote: Record<string, string>) {
  workspace.undone.record({ kind: 'import', paths, wrote })
  for (const path of paths) await workspace.fileCame(path, 'file')
  await workspace.loadTree()
  const { sync } = await import('../../sync-store/src/api')
  sync.nudge()
}
function judged(files: readonly Planned[]): Planned[] {
  return files.map((file) => {
    const inside = insideOnly(file.path)
    if (inside === null) {
      log('error', `import: ${file.path} is not a path inside a space, so nothing was written`)
      throw new Error(ESCAPING)
    }
    return { ...file, path: inside }
  })
}
export const UNWRITABLE = 'That import could not be written.'
const ESCAPING = 'That import would have landed outside the space, so nothing was written.'
interface Placed {
  files: Planned[]
  standing: ReadonlyMap<Planned, string>
}
async function placedOnDisk(plan: Files, target: ImportTarget): Promise<Placed> {
  const at = (path: string) => joinPath(target.root, path)
  const taken = await takenIn(target)
  const asked = new Map<string, Promise<boolean>>()
  const there = (path: string) => {
    const known = asked.get(path) ?? onDisk(at(path))
    asked.set(path, known)
    return known
  }
  let mine: ReadonlySet<string> | null = null
  for (;;) {
    const files = judged(restamped(plan, taken, target.folder, mine)).map(untitled)
    const coming = new Set(files.map((file) => nameKey(file.path)))
    const standing = new Map<Planned, string>()
    const strangers: string[] = []
    await Promise.all(
      files.map(async (file) => {
        const pair = pairOf(file.path)
        const held = await there(file.path)
        if (mine === null || mine.has(nameKey(file.path))) {
          const same = await standsAt(file, at(file.path), held)
          if (same) return void standing.set(file, same)
        }
        if (held || (pair !== null && !coming.has(nameKey(pair)) && (await there(pair)))) strangers.push(file.path)
      }),
    )
    const settled = !taken.size || standing.size === mine?.size
    if (!strangers.length && settled) return { files, standing }
    for (const path of strangers) taken.add(path)
    mine = new Set([...standing.keys()].map((file) => nameKey(file.path)))
  }
}
async function standsAt(file: Planned, path: string, held: boolean): Promise<string | null> {
  if (file.kind === 'file' && file.pages) {
    const note = path.replace(/\.pdf$/i, '.pages')
    if ((await onDisk(note)) && (await sameAs(file, paperOf(note)))) return note
  }
  return held && (await sameAs(file, path)) ? path : null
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
  const tree = await invoke<Entry>('read_tree', { root, options }).catch(() => null)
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
): Planned[] {
  const under = folder.replace(/^\/+|\/+$/g, '')
  const ours = (path: string) => mine === null || mine.has(nameKey(path))
  const there = new Set([...taken].filter((path) => !ours(path)).map(nameKey))
  const held = new Set(there)
  const moved = new Map<string, string>()
  const placed = new Map<Planned, string>()
  const inside = (path: string) => (under ? `${under}/${path}` : path)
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
    if (free !== wanted) moved.set(file.path, under ? free.slice(under.length + 1) : free)
    placed.set(file, free)
  }
  const stepped = (path: string) => {
    const now = path
      ? (landedAt.get(nameKey(path)) ?? folders.get(nameKey(inside(path))) ?? into(inside(path)))
      : inside(path)
    return under ? now.slice(under.length + 1) : now
  }
  const paths = plan.files.map((file) => file.path)
  const space = calledBy([...taken, ...placed.values()])
  return plan.files.map((file) => {
    const was = file.path
    const now = placed.get(file) ?? was
    if (file.kind === 'file') {
      const bytes =
        (moved.size || under) && isCanvas(was)
          ? canvasFollowed(file.bytes, moved, under)
          : (moved.size || under) && isBase(was)
            ? baseFollowed(file.bytes, under, stepped)
            : file.bytes
      return { ...file, path: now, bytes }
    }
    const linked =
      moved.size || under || taken.size ? linksFollowed(file.text, was, moved, paths, under, space) : file.text
    const text = moved.size || under ? basesFollowed(linked, under, stepped) : linked
    return { ...file, path: now, text }
  })
}
