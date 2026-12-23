import { oneEdit } from '@orden/markdown/edits'
import { pairOf } from '@orden/markdown/pages'
import { freePath } from '@orden/markdown/paths'
import {
  movedTo,
  sha256,
  takenOnDisk,
  fileThere,
  folderOf,
  isMarkdownPath,
  samePath,
  within,
  invoke,
  log,
  look,
  quietly,
  readText,
  removeTaking,
  writeNoteNew,
} from '../../platform/src/api'
import type { Retargeting } from '../../link-index/src/api'
import type { HoldCheck } from '@orden/sync-core'
import { keptAway } from '../../away/src/api'
import type { Bookmark, Entry, Read } from '@orden/contracts'
import type { Archive } from '../../space-kept/src/api'
import { unixLines } from '../../documents/src/api'
import { changeText, type HoldsOpen, Unwritten } from '../../file-writes/src/api'
import { inFlight, type Kind } from '../../file-ops/src/api'
import {
  type Binning,
  type Copied,
  type FileAction,
  type FileActions,
  type FileStep,
  type Kept,
  type Outside,
  runsBy,
} from '../../file-undo/src/api'
import { type LeftTab, tabMoved } from '../../session/src/api'
import { services } from './services'

export interface PutsBack extends HoldsOpen {
  readonly undone: FileActions
  readonly archive: Archive
  tabsBack(tabs: readonly LeftTab[]): Promise<void>
  entryAt(path: string): Entry | null
  retarget(from: string, to: string, how?: Retargeting): Promise<number>
  fileMoved(from: string, to: string, kind: Kind): Promise<void>
  fileGone(path: string, kind: 'file' | 'folder', back?: string): Promise<void>
  fileCame(path: string, kind: 'file' | 'folder', key?: string, back?: string, putBack?: boolean): Promise<void>
  puttingBack(path: string, kind: 'file' | 'folder', run: () => Promise<void>): Promise<void>
  undoFileAction(only?: FileAction): Promise<void>
  renameOnDisk(from: string, to: string, kind: Kind): Promise<void>
  holdingUnder(path: string, run: () => Promise<void>): Promise<void>
  loadTree(): Promise<void>
  persist(): void
  readonly bookmarks: { turn(root: string, from: Bookmark[], to: Bookmark[]): void }
  bin(path: string, isFolder: boolean, how?: Binning): Promise<Kept | null>
  takesWritesAt(...paths: string[]): Promise<boolean>
  savedUnder(paths: readonly string[]): Promise<void>
}
export async function undoLastFileAction(ws: PutsBack, only?: FileAction): Promise<void> {
  const action = ws.undone.last
  if (!action || (only && only !== action)) return
  const steps = [...stepsOf(action)].reverse()
  const left = (await ws.takesWritesAt(...writesOf(action)))
    ? await eachStep(steps, (step) => undoOne(ws, step), services().undoOutside)
    : steps
  ws.undone.drop(left.reverse())
  if (left.length) await stayed(ws.undone, 'last', (step) => ws.undoFileAction(step))
  await ws.loadTree()
  ws.persist()
}
export async function stayed(undone: FileActions, on: 'last' | 'next', again: (step: FileAction) => Promise<void>) {
  const step = undone[on]
  if (!step) return
  const { failed } = await import('./notices.svelte')
  failed.tell(on === 'last' ? 'Not undone' : 'Not done', () => void again(step), {
    skip: () => undone.giveUp(step),
    stands: () => undone[on] === step,
  })
}
export function writesOf(action: FileAction): string[] {
  switch (action.kind) {
    case 'move':
    case 'rename':
      return [action.from, action.to]
    case 'delete':
    case 'create':
      return [action.path]
    case 'many':
      return action.steps.flatMap(writesOf)
    case 'keep':
    case 'archive':
    case 'unarchive':
      return [action.root]
    case 'merge':
      return [action.from, action.into]
    case 'split':
    case 'extract':
      return [action.from, action.created]
    case 'replace':
      return action.notes.map((one) => one.path)
    case 'import':
      return action.paths
    case 'copy':
      return [action.path]
    case 'outside':
      return []
  }
}
export type Inside = Exclude<FileStep, { kind: 'outside' }>
const APART: readonly FileStep['kind'][] = ['copy', 'delete']
export const stepsOf = (action: FileAction): readonly FileStep[] => (action.kind === 'many' ? action.steps : [action])
export async function eachStep(
  steps: readonly FileStep[],
  inside: (step: Inside) => Promise<FileStep | null>,
  outside: (steps: readonly Outside[]) => Promise<Outside[]>,
): Promise<FileStep[]> {
  const left: FileStep[] = []
  for (const some of runsBy(steps, (step) => step.kind)) {
    if (left.length) left.push(...some)
    else if (some.every((step) => step.kind === 'outside')) left.push(...(await outside(some)))
    else
      for (const step of some) {
        const goes = step.kind !== 'outside' && (!left.length || APART.includes(step.kind))
        const rest = goes ? await inside(step) : step
        if (rest) left.push(rest)
      }
  }
  return left
}
async function undoOne(ws: PutsBack, action: Inside): Promise<FileStep | null> {
  try {
    switch (action.kind) {
      case 'delete': {
        const was = action.path
        await putBack(ws, action)
        await ws.tabsBack((action.tabs ?? []).map((one) => tabMoved(one, was, action.path)))
        break
      }
      case 'create': {
        if (action.folder) {
          const said = await invoke('remove_empty_folder', { path: action.path })
          if (said === 'filled') throw new Error('it is not empty')
          await ws.fileGone(action.path, 'folder')
          break
        }
        const kept = await ws.bin(action.path, false)
        action.content = kept?.content ?? ''
        if (kept?.trashId) action.trashId = kept.trashId
        else delete action.trashId
        if (kept?.back) action.back = kept.back
        else delete action.back
        await ws.fileGone(action.path, 'file', kept?.trashId ?? kept?.back)
        break
      }
      case 'keep': {
        const { moving } = await import('./list-landing.svelte')
        moving(() => ws.bookmarks.turn(action.root, action.after, action.before))
        break
      }
      case 'merge':
        await unmerge(ws, action)
        break
      case 'split':
      case 'extract':
        return await uncarve(ws, action)
      case 'move':
      case 'rename':
        return await putName(ws, action)
      case 'replace':
        await putWordsBack(ws, action)
        break
      case 'import':
        await unimport(ws, action)
        break
      case 'copy':
        await binMade(ws, action)
        break
      case 'archive':
      case 'unarchive':
        await unarchive(ws, action)
        break
    }
  } catch (error) {
    log('warn', `undo: ${action.kind} ${shownOf(action)} not taken back - ${String(error)}`)
    return action
  }
  return null
}
function shownOf(action: FileAction): string {
  if (action.kind === 'delete' || action.kind === 'create' || action.kind === 'copy') return action.path
  if (action.kind === 'move' || action.kind === 'rename') return `${action.from} -> ${action.to}`
  return ''
}
export async function takeBack(ws: PutsBack, action: Extract<FileAction, { kind: 'import' }>): Promise<void> {
  if ((await undoOne(ws, action)) === null) ws.undone.giveUp(action)
  else if (ws.undone.last === action) await stayed(ws.undone, 'last', (step) => ws.undoFileAction(step))
}
async function binMade(ws: PutsBack, { path, folder }: Copied) {
  if (!(await fileThere(path))) return
  const kept = await ws.bin(path, folder, { madeHere: true })
  await ws.fileGone(path, folder ? 'folder' : 'file', kept?.trashId ?? kept?.back)
}
async function unimport(ws: PutsBack, { paths, wrote }: Extract<FileAction, { kind: 'import' }>) {
  await ws.savedUnder(paths)
  const asLanded = async (path: string) => {
    const read = await invoke<ArrayBuffer | number[]>('read_file', { path }).catch(() => null)
    return read && (wrote[path] ?? []).includes(await sha256(new Uint8Array(read)))
  }
  const left: string[] = []
  for (const path of paths) {
    const pair = pairOf(path)
    const landed = await asLanded(path)
    if (landed === null && (await fileThere(path))) left.push(path)
    if (!landed || (pair !== null && (await asLanded(pair)) === false)) continue
    await binMade(ws, { path, folder: false }).catch((error: unknown) => {
      log('warn', `undo: ${path} is still there - ${String(error)}`)
      left.push(path)
    })
  }
  if (left.length) throw new Error(`${left.join(', ')} would not read or go`)
}
export async function putBack(
  ws: Pick<PutsBack, 'puttingBack' | 'fileCame'>,
  action: Extract<FileAction, { kind: 'delete' }>,
): Promise<string> {
  const kind = action.folder ? 'folder' : 'file'
  await ws.puttingBack(action.path, kind, async () => {
    action.path = await writtenBack(action)
    await ws.fileCame(action.path, kind, undefined, action.back ?? action.trashId, true)
    for (const path of action.restored ?? []) await ws.fileCame(path, 'file')
  })
  return action.path
}
async function writtenBack(action: Extract<FileAction, { kind: 'delete' }>): Promise<string> {
  if (!action.trashId && action.notes) {
    const missing: { path: string; content: string }[] = []
    let ours = false
    for (const note of action.notes) {
      const there = note.id ? await backAt(note.id) : null
      if (there === null) missing.push(note)
      else if (within(action.path, there) !== null) ours = true
    }
    const top = ours ? action.path : await invoke<string>('fresh_folder', { path: action.path })
    if (ours) await invoke('create_folder', { path: top })
    const at = (path: string) => movedTo(path, action.path, top) ?? path
    for (const path of action.folders ?? []) await invoke('create_folder', { path: at(path) })
    const restored: string[] = []
    for (const note of missing) restored.push(await writeBeside(at(note.path), note.content))
    action.restored = restored
    action.folders = (action.folders ?? []).map(at)
    return top
  }
  const already = action.back && !action.folder ? await backAt(action.back) : null
  if (already !== null) return already
  if (!action.trashId) {
    if (!action.content && !(isMarkdownPath(action.path) && !action.folder)) {
      throw new Error('there is nothing to put back')
    }
    return writeBeside(action.path, action.content)
  }
  const restored = await invoke<string>('restore_trash', { id: action.trashId }).catch(quietly)
  if (restored !== undefined) return action.trashedAt ? cameOver(action, restored) : restored || action.path
  if (!action.content) throw new Error('the deleted note is no longer in the trash')
  return writeBeside(action.path, action.content)
}
async function backAt(id: string): Promise<string | null> {
  const { sync } = await import('../../sync-store/src/api')
  const there = sync.pathOf(id)
  return there !== null && (await sync.broughtBack(id, there)) ? there : null
}
async function cameOver(action: Extract<FileAction, { kind: 'delete' }>, restored: string) {
  const left = action.trashedAt
  const from = restored || left?.path
  if (!left || !from) return action.path
  if (samePath(from, action.path)) {
    delete action.trashedAt
    return from
  }
  const to = await freeBeside(action.path)
  await invoke('create_folder', { path: folderOf(to) }).catch(quietly)
  await invoke('rename_note', { from, to })
  for (let up = folderOf(from); within(left.root, up) !== null; up = folderOf(up)) {
    await invoke('remove_empty_folder', { path: up }).catch(quietly)
  }
  delete action.trashedAt
  return to
}
async function writeBeside(path: string, content: string): Promise<string> {
  const at = await writeNoteNew(path, content, 'next')
  if (at === null) throw new Error(`${path} could not be put back`)
  return at
}
async function freeBeside(path: string): Promise<string> {
  const found: string[] = []
  for (;;) {
    const at = freePath(path, (candidate) => found.includes(candidate))
    if (!(await takenOnDisk(at))) return at
    found.push(at)
  }
}
async function stillSaying(ws: PutsBack, path: string, words: string): Promise<Read | null> {
  const read = await look(path)
  if (read.kind === 'unread') throw new Error(`${path} could not be read`)
  const open = ws.documentAt(path)
  open?.flush()
  const says = (now: string) => unixLines(now) === unixLines(words)
  return read.kind === 'text' && says(read.text) && says(open?.text ?? words) ? read : null
}
export async function heldIn(path: string): Promise<Pick<Kept, 'notes' | 'folders'> | null> {
  const away = keptAway.under(path)
  if (away.reduce((all, one) => all + one.size, 0) > HELD) return null
  if (away.length && !(await keptAway.bringBackUnder(path))) return null
  const options = { papers: true, every: true }
  const listed = await invoke<Entry>('read_tree', { root: path, options }).catch(() => null)
  if (!listed) return null
  const { sync } = await import('../../sync-store/src/api')
  const notes: NonNullable<Kept['notes']> = []
  const folders: string[] = []
  let size = 0
  const walk = async (entry: Entry): Promise<boolean> => {
    for (const one of entry.children) {
      if (one.is_dir) {
        folders.push(one.path)
        if (!(await walk(one))) return false
        continue
      }
      if (CLUTTER.test(one.name)) continue
      const content = await readText(one.path)
      if (content === null) return false
      size += content.length
      if (size > HELD) return false
      const id = sync.tracked(one.path)?.id
      notes.push({ path: one.path, content, ...(id ? { id } : {}) })
    }
    return true
  }
  return (await walk(listed)) ? { notes, folders } : null
}
export async function accountHoldsAll(
  path: string,
  holds: (path: string, how: HoldCheck) => Promise<boolean>,
): Promise<boolean> {
  const options = { papers: true, every: true, showHidden: true }
  const listed = await invoke<Entry>('read_tree', { root: path, options }).catch(() => null)
  if (!listed) return false
  const budget = { left: HOLDS_READ }
  const walk = async (entry: Entry): Promise<boolean> => {
    if (entry.unlisted) return false
    for (const one of entry.children) {
      if (one.name.startsWith('.')) return false
      if (one.is_dir) {
        if (!(await walk(one))) return false
      } else if (CLUTTER.test(one.name)) {
        continue
      } else if (!isMarkdownPath(one.name)) {
        return false
      } else if (!(await holds(one.path, { modified: one.modified, budget }))) {
        return false
      }
    }
    return true
  }
  return walk(listed)
}
const HOLDS_READ = 16_000_000
const CLUTTER = /^(~\$.*|thumbs\.db|desktop\.ini|Icon\r)$/i
const HELD = 4_000_000
async function unarchive(ws: PutsBack, action: Extract<FileAction, { kind: 'archive' | 'unarchive' }>) {
  ws.archive.change(action.root, action.restored, action.archived)
  await ws.tabsBack(action.closed)
}
export async function putWordsBack(ws: HoldsOpen, action: Extract<FileAction, { kind: 'replace' }>) {
  for (const note of action.notes) {
    if (note.down || ws.documentAt(note.path)) continue
    const now = await readText(note.path)
    if (now === null) throw new Error(`${note.path} will not read, so nothing is written over it`)
  }
  const { mergedOn } = await import('@orden/sync-core')
  const met: string[] = []
  for (const note of action.notes) {
    if (note.down) continue
    const key = ws.documentAt(note.path)?.key
    const wrote = await changeText(ws, note.path, (now, past) => {
      if (note.taken === undefined) return past(note.after, note.edits)
      return note.taken === key ? now : mergedOn(unixLines(note.after), now, unixLines(note.content))
    }).catch((error: unknown) => {
      if (key && error instanceof Unwritten) note.taken = key
      throw error
    })
    if (wrote.kind === 'left') met.push(note.path)
    else note.down = true
  }
  if (met.length) throw new Error(`${met.join(', ')} says something else now where it was changed`)
  for (const note of action.notes) {
    delete note.taken
    delete note.down
  }
}
async function saysAgain(ws: PutsBack, path: string, after: string, before: string): Promise<boolean> {
  const [was, words] = [unixLines(after), unixLines(before)]
  return (await changeText(ws, path, (now) => (now === was || now === words ? words : null))).kind !== 'left'
}
type Replaced = Extract<FileAction, { kind: 'replace' }>
export function undoOf(changes: readonly { path: string; before: string; after: string }[]): Replaced {
  const notes: { path: string; content: string; after: string }[] = []
  for (const one of changes) {
    const held = notes.find((note) => samePath(note.path, one.path))
    if (held) held.after = one.after
    else notes.push({ path: one.path, content: one.before, after: one.after })
  }
  const edits = notes.flatMap((note) => {
    const edit = oneEdit(note.after, note.content)
    return edit ? [{ ...note, edits: [edit] }] : []
  })
  return { kind: 'replace', notes: edits }
}
async function linksBack(ws: PutsBack, changes: readonly { path: string; before: string; after: string }[]) {
  const left: Replaced = { kind: 'replace', notes: [] }
  for (const note of undoOf(changes).notes) {
    await putWordsBack(ws, { kind: 'replace', notes: [note] }).catch((error: unknown) => {
      log('warn', `undo: the links in ${note.path} are not taken back - ${String(error)}`)
      left.notes.push(note)
    })
  }
  return left.notes.length ? left : null
}
async function putName(ws: PutsBack, action: Extract<FileAction, { kind: 'move' | 'rename' }>) {
  if (action.kind === 'move' && action.carries) {
    ;(await import('./moving-space')).followsTo(action.from)
  }
  const kind = ws.entryAt(action.to)?.is_dir === true ? 'folder' : 'file'
  const back = action.kind === 'move' ? await services().chatsCarried(action.to, folderOf(action.from)) : null
  await inFlight(action.from, () =>
    ws.holdingUnder(action.to, async () => {
      await ws.renameOnDisk(action.to, action.from, kind).catch(async (error: unknown) => {
        await back?.()
        throw error
      })
      if (action.rewrote) {
        await ws.retarget(action.to, action.from, { moved: true }).catch((error: unknown) => {
          log('warn', `undo: the links to ${action.from} are not turned back - ${String(error)}`)
        })
      }
      await ws.fileMoved(action.to, action.from, kind)
    }),
  )
  const wrote = (action.wrote ?? []).map((one) => ({
    ...one,
    path: movedTo(one.path, action.to, action.from) ?? one.path,
  }))
  const left = await linksBack(ws, wrote)
  if (action.nests) {
    await invoke('remove_empty_folder', { path: folderOf(action.to) }).catch(quietly)
  }
  if (action.kind === 'move' && action.carries) {
    await (await import('./moving-space')).tabsFollow(action.from)
  }
  return left
}
async function unmerge(ws: PutsBack, action: Extract<FileAction, { kind: 'merge' }>) {
  if (!(await saysAgain(ws, action.into, action.intoAfter, action.intoContent))) {
    throw new Error(`${action.into} has been written in since the merge`)
  }
  const from = await putBack(ws, {
    kind: 'delete',
    path: action.from,
    content: action.fromContent,
    ...(action.back ? { back: action.back } : {}),
  })
  const others = (path: string) => !samePath(path, action.into) && !samePath(path, action.from)
  const relinks = samePath(from, action.from) ? (action.relinks ?? []).filter((one) => others(one.path)) : []
  const left = await linksBack(ws, relinks)
  const restored = relinks.filter((one) => !left?.notes.some((note) => samePath(note.path, one.path)))
  const rest = action.relinked?.filter(others).filter((path) => !restored.some((one) => samePath(one.path, path)))
  if (!rest || rest.length) await ws.retarget(action.into, from, rest ? { only: rest } : {})
}
async function uncarve(ws: PutsBack, action: Extract<FileAction, { kind: 'split' | 'extract' }>) {
  const untouched = await stillSaying(ws, action.created, action.createdContent)
  if (!(await saysAgain(ws, action.from, action.fromAfter, action.fromContent))) {
    throw new Error(`${action.from} has been written in since it was carved`)
  }
  if (untouched) {
    await removeTaking(action.created, untouched)
    await ws.fileGone(action.created, 'file')
  }
  const others = (path: string) => !samePath(path, action.from) && !samePath(path, action.created)
  const relinks = (action.relinks ?? []).filter((one) => others(one.path))
  return linksBack(ws, relinks)
}
