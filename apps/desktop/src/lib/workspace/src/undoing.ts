import { oneEdit } from '@orden/markdown/edits'
import { freePath } from '@orden/markdown/paths'
import {
  movedTo,
  sha256,
  onDisk,
  folderOf,
  isMarkdownPath,
  samePath,
  within,
  invoke,
  log,
  oneWriteAt,
  readText,
  writeInTurn,
  writeNoteNew,
} from '../../platform/src/api'
import { applied, appliedToFile, type Edit, endingsLike } from '@orden/scan/search/replace'
import { links, type Retargeting } from '../../link-index/src/api'
import type { HoldCheck } from '@orden/sync-core'
import { keptAway } from '../../away/src/api'
import { absurd, type Bookmark, type Entry, type Saved } from '@orden/contracts'
import type { Archive } from '../../space-kept/src/api'
import type { NoteDoc } from '../../documents/src/api'
import { writeFile, writeNewNote } from '../../file-writes/src/api'
import { inFlight, type Kind } from '../../file-ops/src/api'
import type { Binning, FileAction, FileActions, Kept } from '../../file-undo/src/api'
import { services } from './services'

export interface PutsBack {
  readonly undone: FileActions
  readonly archive: Archive
  openEntry(path: string, how?: { activate?: boolean }): Promise<void>
  documentAt(path: string): NoteDoc | null
  saveNow(note: NoteDoc, path: string): Promise<Saved>
  entryAt(path: string): Entry | null
  reload(path: string, content: string): void
  retarget(from: string, to: string, how?: Retargeting): Promise<number>
  fileMoved(from: string, to: string, kind: Kind): Promise<void>
  fileGone(path: string, kind: 'file' | 'folder', back?: string): Promise<void>
  fileCame(path: string, kind: 'file' | 'folder', key?: string, back?: string, putBack?: boolean): Promise<void>
  undoFileAction(only?: FileAction): Promise<void>
  renameOnDisk(from: string, to: string, kind: Kind): Promise<void>
  holdingUnder(path: string, run: () => Promise<void>): Promise<void>
  loadTree(): Promise<void>
  persist(): void
  readonly bookmarks: { put(root: string, list: Bookmark[]): void }
  bin(path: string, isFolder: boolean, how?: Binning): Promise<Kept | null>
  takesWritesAt(...paths: string[]): Promise<boolean>
}
export async function undoLastFileAction(ws: PutsBack): Promise<void> {
  const action = ws.undone.last
  if (!action) return
  if (!(await ws.takesWritesAt(...writesOf(action)))) {
    await refused(ws, action)
    return
  }
  if (action.kind === 'many') {
    const left = await undoSteps(ws, action.steps)
    if (left.length) {
      action.steps = left
      await ws.loadTree()
      await refused(ws, action)
      return
    }
  } else if (!(await undoOne(ws, action))) {
    await refused(ws, action)
    return
  }
  ws.undone.drop()
  await ws.loadTree()
  ws.persist()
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
      return action.made.map((one) => one.path)
    case 'outside':
      return []
  }
}
async function undoSteps(ws: PutsBack, steps: readonly FileAction[]): Promise<FileAction[]> {
  const stayed: FileAction[] = []
  for (let at = steps.length - 1; at >= 0; at -= 1) {
    const step = steps[at]
    if (!step || (await undoOne(ws, step))) continue
    if (step.kind !== 'delete') return [...steps.slice(0, at + 1), ...stayed]
    stayed.unshift(step)
  }
  return stayed
}
async function refused(ws: PutsBack, action: FileAction) {
  const { failed } = await import('./notices.svelte')
  failed.tell(
    () => void ws.undoFileAction(action),
    true,
    () => ws.undone.giveUp(action),
  )
}
async function undoOne(ws: PutsBack, action: FileAction): Promise<boolean> {
  try {
    switch (action.kind) {
      case 'delete': {
        const was = action.path
        action.path = await putBack(action)
        await ws.fileCame(
          action.path,
          action.folder ? 'folder' : 'file',
          undefined,
          action.back ?? action.trashId,
          true,
        )
        for (const one of action.tabs ?? [])
          await ws.openEntry(movedTo(one, was, action.path) ?? one, { activate: false })
        break
      }
      case 'create': {
        if (action.folder) {
          await invoke('remove_empty_folder', { path: action.path })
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
      case 'many':
        if ((await undoSteps(ws, action.steps)).length) return false
        break
      case 'keep': {
        const { moving } = await import('./list-landing.svelte')
        moving(() => ws.bookmarks.put(action.root, action.before))
        break
      }
      case 'merge':
        await unmerge(ws, action)
        break
      case 'split':
      case 'extract':
        await uncarve(ws, action)
        break
      case 'move':
      case 'rename':
        await putName(ws, action)
        break
      case 'replace':
        await putWordsBack(ws, action)
        break
      case 'import':
        await unimport(ws, action)
        break
      case 'copy':
        await uncopy(ws, action)
        break
      case 'archive':
      case 'unarchive':
        await unarchive(ws, action)
        break
      case 'outside':
        await services().undoOutside(action)
        break
    }
  } catch (error) {
    log('warn', `undo: ${action.kind} ${shownOf(action)} not taken back - ${String(error)}`)
    return false
  }
  return true
}
function shownOf(action: FileAction): string {
  if (action.kind === 'delete' || action.kind === 'create') return action.path
  if (action.kind === 'move' || action.kind === 'rename') return `${action.from} -> ${action.to}`
  return ''
}
async function unimport(ws: PutsBack, action: Extract<FileAction, { kind: 'import' }>) {
  for (const path of action.paths) {
    const wrote = action.wrote[path]
    if (wrote === undefined) {
      const kept = await ws.bin(path, false, { madeHere: true }).catch(() => false as const)
      if (kept !== false) await ws.fileGone(path, 'file', kept?.trashId ?? kept?.back)
      continue
    }
    const now = await readText(path)
    if (now === null || (await sha256(now)) !== wrote) continue
    const gone = await invoke('delete_note', { path })
      .then(() => true)
      .catch(() => false)
    if (gone) await ws.fileGone(path, 'file')
  }
}
async function uncopy(ws: PutsBack, action: Extract<FileAction, { kind: 'copy' }>) {
  for (const { path, folder } of action.made) {
    const kept = await ws.bin(path, folder, { madeHere: true })
    await ws.fileGone(path, folder ? 'folder' : 'file', kept?.trashId ?? kept?.back)
  }
}
export async function putBack(action: Extract<FileAction, { kind: 'delete' }>): Promise<string> {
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
  const restored = await invoke<string>('restore_trash', { id: action.trashId }).catch(() => null)
  if (restored !== null) return action.trashedAt ? cameOver(action, restored) : restored || action.path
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
  await invoke('create_folder', { path: folderOf(to) }).catch(() => undefined)
  await invoke('rename_note', { from, to })
  for (let up = folderOf(from); within(left.root, up) !== null; up = folderOf(up)) {
    await invoke('remove_empty_folder', { path: up }).catch(() => undefined)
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
    if (!(await onDisk(at))) return at
    found.push(at)
  }
}
async function stillSays(ws: PutsBack, path: string, words: string): Promise<boolean> {
  const open = ws.documentAt(path)
  if (open) open.flush()
  const now = open?.text ?? (await readText(path))
  if (now === null) return false
  return now.replace(/\r\n/g, '\n') === words.replace(/\r\n/g, '\n')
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
  await ws.archive.change(action.root, action.restored, action.archived)
  for (const path of action.closed) await ws.openEntry(path)
}
async function putWordsBack(ws: PutsBack, action: Extract<FileAction, { kind: 'replace' }>) {
  for (const note of action.notes) {
    if (note.down || ws.documentAt(note.path)) continue
    const now = await readText(note.path)
    if (now === null) throw new Error(`${note.path} will not read, so nothing is written over it`)
  }
  for (const note of action.notes) {
    if (note.down) continue
    const open = ws.documentAt(note.path)
    if (open) {
      if (note.taken !== open.key) {
        open.flush()
        if (note.taken === undefined) open.take(note.edits, note.after)
        else await mergeBack(open, note)
        note.taken = open.key
      }
      const saved = await ws.saveNow(open, note.path)
      switch (saved.kind) {
        case 'written':
        case 'deferred':
          break
        case 'refused':
        case 'gone':
          throw new Error(`${note.path} was not written: ${saved.why}`)
        default:
          absurd(saved)
      }
      note.down = true
      continue
    }
    const down = await oneWriteAt(note.path, async (turn) => {
      const file = await readText(note.path)
      if (file === null) throw new Error(`${note.path} will not read, so nothing is written over it`)
      const now = endingsLike(file, note.after)
      const words = now === note.after ? note.content : carriedPast(note, file, now)
      await turn.write(() => writeInTurn(note.path, words))
      return words
    })
    links.noteSaved(note.path, down)
    note.down = true
  }
  for (const note of action.notes) {
    delete note.taken
    delete note.down
  }
}
async function mergeBack(open: NoteDoc, note: { content: string; after: string }) {
  const { mergedOn } = await import('@orden/sync-core')
  const content = note.content.replace(/\r\n?/g, '\n')
  const merged = mergedOn(note.after.replace(/\r\n?/g, '\n'), open.text, content)
  const edit = oneEdit(open.text, merged)
  if (edit) open.edited([edit], merged)
}
function carriedPast(note: { after: string; edits: readonly Edit[] }, file: string, now: string): string {
  const since = oneEdit(note.after, now)
  if (!since) return applied(now, note.edits)
  const grew = since.insert.length - (since.to - since.from)
  const carried = note.edits.flatMap((one) => {
    if (one.to <= since.from) return [one]
    if (one.from >= since.to) return [{ ...one, from: one.from + grew, to: one.to + grew }]
    return []
  })
  return file === now ? applied(now, carried) : appliedToFile(file, carried)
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
      if (action.rewrote) await ws.retarget(action.to, action.from, { moved: true }).catch(() => undefined)
      await ws.fileMoved(action.to, action.from, kind)
    }),
  )
  for (const one of action.wrote ?? []) {
    const path = movedTo(one.path, action.to, action.from) ?? one.path
    if (await stillSays(ws, path, one.after)) {
      await writeFile(path, one.before)
      ws.reload(path, one.before)
    }
  }
  if (action.nests) {
    await invoke('remove_empty_folder', { path: folderOf(action.to) }).catch(() => undefined)
  }
  if (action.kind === 'move' && action.carries) {
    await (await import('./moving-space')).tabsFollow(action.from)
  }
}
async function unmerge(ws: PutsBack, action: Extract<FileAction, { kind: 'merge' }>) {
  if (!(await stillSays(ws, action.into, action.intoAfter))) {
    throw new Error(`${action.into} has been written in since the merge`)
  }
  await writeFile(action.into, action.intoContent)
  const from = await writeNewNote(action.from, action.fromContent)
  if (action.back) await ws.fileCame(from, 'file', undefined, action.back)
  ws.reload(action.into, action.intoContent)
  const others = (path: string) => !samePath(path, action.into) && !samePath(path, action.from)
  const restored = await relinksBack(ws, samePath(from, action.from) ? (action.relinks ?? []) : [], others)
  const rest = action.relinked?.filter(others).filter((path) => !restored.some((one) => samePath(one, path)))
  if (!rest || rest.length) await ws.retarget(action.into, from, rest ? { only: rest } : {})
}
async function uncarve(ws: PutsBack, action: Extract<FileAction, { kind: 'split' | 'extract' }>) {
  if (!(await stillSays(ws, action.from, action.fromAfter))) {
    throw new Error(`${action.from} has been written in since it was carved`)
  }
  const untouched = await stillSays(ws, action.created, action.createdContent)
  await writeFile(action.from, action.fromContent)
  if (untouched) {
    await invoke('delete_note', { path: action.created }).catch(() => undefined)
    await ws.fileGone(action.created, 'file')
  }
  ws.reload(action.from, action.fromContent)
  const others = (path: string) => !samePath(path, action.from) && !samePath(path, action.created)
  await relinksBack(ws, action.relinks ?? [], others)
}
async function relinksBack(
  ws: PutsBack,
  relinks: readonly { path: string; before: string; after: string }[],
  others: (path: string) => boolean,
): Promise<string[]> {
  const restored: string[] = []
  for (const one of relinks.filter((each) => others(each.path))) {
    if (!(await stillSays(ws, one.path, one.after))) continue
    await writeFile(one.path, one.before)
    ws.reload(one.path, one.before)
    restored.push(one.path)
  }
  return restored
}
