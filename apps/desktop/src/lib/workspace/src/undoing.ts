import { oneEdit } from '@orden/markdown/edits'
import { pairOf } from '@orden/markdown/pages'
import { mergedOn } from '@orden/sync-core'
import {
  andAbove,
  movedTo,
  fileHash,
  fileThere,
  folderOf,
  isMarkdownPath,
  samePath,
  within,
  invoke,
  log,
  look,
  oneWriteAt,
  pathKey,
  quietly,
  readText,
  removeTaking,
  wordsHash,
  writeNoteNew,
} from '../../platform/src/api'
import type { Retargeting } from '../../link-index/src/api'
import { keptAway } from '../../away/src/api'
import type { Bookmark, Cause, Entry, Read } from '@orden/contracts'
import type { Archive } from '../../space-kept/src/api'
import { unixLines } from '../../documents/src/api'
import { type Changed, changeText, type HoldsOpen, type Make, turned, Unwritten } from '../../file-writes/src/api'
import type { FileOps } from '../../file-ops/src/api'
import { inFlight } from '../../file-ops/src/late'
import {
  type Binning,
  type Copied,
  type FileAction,
  type FileActions,
  type FileStep,
  type Kept,
  type Outside,
  parts as fileUndo,
  type Rewrote,
  runsBy,
  startsAs,
  stepsOf,
} from '../../file-undo/src/api'
import { type LeftTab, tabMoved } from '../../session/src/api'
import { asOne, noted, saidBesideLinks, turnBack } from './halves'
import { each, type Ended } from './left'
import { failed } from './notices.svelte'
import { services } from './services'
import type { Goer } from './relocating'

export interface Takes {
  takesWritesAt(...paths: string[]): Promise<boolean>
  takesWordsAt(...paths: string[]): Promise<boolean>
}
export async function taken(ws: Takes, action: FileAction): Promise<boolean> {
  const steps = stepsOf(action)
  const words = steps.filter((step) => step.kind === 'replace').flatMap(writesOf)
  const places = steps.filter((step) => step.kind !== 'replace').flatMap(writesOf)
  return (await ws.takesWritesAt(...places)) && (await ws.takesWordsAt(...words))
}
export interface PutsBack extends HoldsOpen, Takes {
  readonly fileOps: Pick<FileOps, 'holdingAll'>
  readonly undone: FileActions
  readonly archive: Archive
  tabsBack(tabs: readonly LeftTab[]): Promise<void>
  retarget(from: string, to: string, how?: Retargeting): Promise<number>
  retargetAll(moves: readonly Goer[], how?: Retargeting): Promise<number>
  filesMoved(moves: readonly Goer[], by: object, cause: null): Promise<void>
  fileGone(path: string, kind: 'file' | 'folder', back?: string): Promise<void>
  fileCame(
    path: string,
    kind: 'file' | 'folder',
    back: string | null,
    key: undefined,
    cause: Cause | null,
  ): Promise<void>
  puttingBack(
    was: string,
    kind: 'file' | 'folder',
    back: string | null,
    run: (path: string) => Promise<string | null>,
  ): Promise<void>
  undoFileAction(only?: FileAction): Promise<void>
  renamedOnDisk<G extends Goer>(goers: readonly G[]): Promise<Ended<G>>
  holdingUnder<T>(paths: readonly string[], run: () => Promise<T>): Promise<T>
  loadTree(): Promise<void>
  readonly bookmarks: { turn(root: string, from: Bookmark[], to: Bookmark[]): void }
  bin(path: string, isFolder: boolean, how?: Binning): Promise<Kept | null>
  savedUnder(paths: readonly string[]): Promise<void>
}
export async function undoLastFileAction(ws: PutsBack, only?: FileAction): Promise<void> {
  const action = ws.undone.last
  if (!action || (only && !startsAs(action, only))) return
  const steps = [...stepsOf(action)].reverse()
  const left = (await taken(ws, action))
    ? await eachStep(
        steps,
        (step) => undoOne(ws, step),
        services().undoOutside,
        (some) => putNames(ws, some),
      )
    : steps
  ws.undone.drop(left.reverse())
  if (left.length) stayed(ws.undone, 'last', (step) => ws.undoFileAction(step))
  await ws.loadTree()
}
export function stayed(undone: FileActions, on: 'last' | 'next', again: (step: FileAction) => Promise<void>) {
  const step = undone[on]
  if (!step) return
  failed.tell(on === 'last' ? 'Not undone' : 'Not done', () => void again(step), {
    skip: () => undone.giveUp(step),
    stands: () => undone[on] === step,
  })
}
function writesOf(action: FileStep): string[] {
  switch (action.kind) {
    case 'move':
    case 'rename':
      return [action.from, action.to]
    case 'delete':
    case 'create':
      return [action.path]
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
export async function eachStep(
  steps: readonly FileStep[],
  inside: (step: Inside) => Promise<FileStep | null>,
  outside: (steps: readonly Outside[]) => Promise<Outside[]>,
  names?: (steps: readonly Named[]) => Promise<FileStep[]>,
): Promise<FileStep[]> {
  const left: FileStep[] = []
  for (const some of runsBy(steps, (step) => step.kind)) {
    if (left.length) left.push(...some)
    else if (some.every((step) => step.kind === 'outside')) left.push(...(await outside(some)))
    else if (names && some.every((step): step is Named => step.kind === 'move' || step.kind === 'rename'))
      for (const run of apart(some)) left.push(...(left.length ? run : await names(run)))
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
      case 'keep':
        await bookmarksTurned(ws, action.root, action.after, action.before)
        break
      case 'merge':
        await unmerge(ws, action)
        break
      case 'split':
      case 'extract':
        return await uncarve(ws, action)
      case 'move':
      case 'rename':
        return (await putNames(ws, [action]))[0] ?? null
      case 'replace':
        return await putWordsBack(ws, action)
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
    log('warn', `undo: ${action.kind} ${writesOf(action).slice(0, 2).join(' -> ')} not taken back - ${String(error)}`)
    return action
  }
  return null
}
export async function bookmarksTurned(
  ws: Pick<PutsBack, 'bookmarks'>,
  root: string,
  from: Bookmark[],
  to: Bookmark[],
): Promise<void> {
  const { moving } = await import('./list-landing.svelte')
  moving(() => ws.bookmarks.turn(root, from, to))
}
export async function takeBack(ws: PutsBack, action: Extract<FileAction, { kind: 'import' }>): Promise<void> {
  if ((await undoOne(ws, action)) === null) ws.undone.giveUp(action)
  else if (ws.undone.last === action) stayed(ws.undone, 'last', (step) => ws.undoFileAction(step))
}
async function binMade(ws: PutsBack, { path, folder }: Copied) {
  if (!(await fileThere(path))) return
  const kept = await ws.bin(path, folder, { madeHere: true })
  await ws.fileGone(path, folder ? 'folder' : 'file', kept?.trashId ?? kept?.back)
}
async function unimport(ws: PutsBack, { paths, wrote }: Extract<FileAction, { kind: 'import' }>) {
  await ws.savedUnder(paths)
  const asLanded = async (path: string) => {
    const hash = await fileHash(path).catch(() => null)
    return hash && (wrote[path] ?? []).includes(hash)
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
  const back = action.back ?? action.trashId ?? null
  await ws.puttingBack(action.path, kind, back, async (path) => {
    await follows(action, path)
    action.path = await writtenBack(action)
    await ws.fileCame(action.path, kind, back, undefined, null)
    for (const path of action.restored ?? []) await ws.fileCame(path, 'file', null, undefined, null)
    return action.path
  })
  return action.path
}
async function follows(action: FileStep & { path: string }, path: string): Promise<void> {
  if (!samePath(action.path, path)) (await fileUndo()).rewritten(action, action.path, path)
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
    const top = ours ? action.path : await invoke('fresh_folder', { path: action.path })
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
  const restored = await invoke('restore_trash', { id: action.trashId }).catch(quietly)
  if (restored !== undefined) return restored || action.path
  if (!action.content) throw new Error('the deleted note is no longer in the trash')
  return writeBeside(action.path, action.content)
}
async function backAt(id: string): Promise<string | null> {
  const { sync } = await import('../../sync-store/src/api')
  const there = sync.pathOf(id)
  return there !== null && (await sync.broughtBack(id, there)) ? there : null
}
async function writeBeside(path: string, content: string): Promise<string> {
  const at = await oneWriteAt(path, (turn) => turn.write(() => writeNoteNew(path, content, 'next')))
  if (at === null) throw new Error(`${path} could not be put back`)
  return at
}
async function stillSaying(ws: PutsBack, path: string, words: string): Promise<Read | null> {
  const read = await look(path)
  if (read.kind === 'unread') throw new Error(`${path} could not be read`)
  const open = ws.documentAt(path)
  const says = (now: string) => unixLines(now) === unixLines(words)
  return read.kind === 'text' && says(read.text) && says(open?.text ?? words) ? read : null
}
export async function heldIn(path: string): Promise<Pick<Kept, 'notes' | 'folders'> | null> {
  const away = keptAway.under(path)
  if (away.reduce((all, one) => all + one.size, 0) > HELD) return null
  if (away.length && !(await keptAway.bringBackUnder(path))) return null
  const options = { papers: true, every: true }
  const listed = await invoke('read_tree', { root: path, options }).catch(() => null)
  if (!listed) return null
  const { sync } = await import('../../sync-store/src/api')
  const notes: NonNullable<Kept['notes']> = []
  const folders: string[] = []
  let size = 0
  for (const one of allUnder(listed)) {
    if (one.is_dir) {
      folders.push(one.path)
      continue
    }
    if (CLUTTER.test(one.name)) continue
    const content = await readText(one.path)
    if (content === null || (size += content.length) > HELD) return null
    const id = sync.tracked(one.path)?.id
    notes.push({ path: one.path, content, ...(id ? { id } : {}) })
  }
  return { notes, folders }
}
const allUnder = (entry: Entry): Entry[] => entry.children.flatMap((one) => [one, ...allUnder(one)])
export type Listing = Readonly<Record<string, number>>
export async function accountHoldsAll(path: string): Promise<Listing | null> {
  const options = { papers: true, every: true, showHidden: true }
  const listed = await invoke('read_tree', { root: path, options }).catch(() => null)
  if (!listed) return null
  const under = allUnder(listed)
  const files = under.filter((one) => !one.is_dir && !CLUTTER.test(one.name))
  if ([listed, ...under].some((one) => one.unlisted)) return null
  if (under.some((one) => one.name.startsWith('.')) || !files.every((one) => isMarkdownPath(one.name))) return null
  const { sync } = await import('../../sync-store/src/api')
  const budget = { left: HOLDS_READ }
  for (const { path, modified } of files) if (!(await sync.holds(path, { modified, budget }))) return null
  const named = (one: Entry) => `${within(path, one.path) ?? ''}${one.is_dir ? '/' : ''}`
  return Object.fromEntries(under.map((one) => [named(one), one.modified]))
}
const HOLDS_READ = 16_000_000
const CLUTTER = /^(~\$.*|thumbs\.db|desktop\.ini|Icon\r)$/i
const HELD = 4_000_000
async function unarchive(ws: PutsBack, action: Extract<FileAction, { kind: 'archive' | 'unarchive' }>) {
  ws.archive.change(action.root, action.restored, action.archived)
  await ws.tabsBack(action.closed)
}
type Replaced = Extract<FileAction, { kind: 'replace' }>
export async function putWordsBack(ws: HoldsOpen, step: Replaced): Promise<Replaced | null> {
  const left: Replaced['notes'] = []
  for (const note of step.notes) {
    const key = ws.documentAt(note.path)?.key
    const did = ({ before, after }: Changed) => {
      if (before !== after) note.undid = { before, after }
    }
    const back: Make = (now, past) => {
      if (note.taken === undefined) return past(note.after, note.edits)
      return note.taken === key ? now : mergedOn(unixLines(note.after), now, unixLines(note.content))
    }
    try {
      const wrote = await changeText(ws, note.path, back, { cause: null })
      if (wrote.kind === 'left') throw new Error('it says something else now where it was changed')
      did(wrote)
    } catch (error) {
      if (key && error instanceof Unwritten) {
        note.taken = key
        did(error.wrote)
      }
      log('warn', `undo: the words in ${note.path} are not put back - ${String(error)}`)
      left.push(note)
    }
  }
  if (left.length === step.notes.length) return left.length ? step : null
  return left.length ? { ...step, notes: left } : null
}
async function saysAgain(ws: PutsBack, path: string, after: string, before: string, first?: () => Promise<void>) {
  const there = ws.documentAt(path)?.text ?? (await readText(path))
  if (there === null) throw new Error(`${path} could not be read`)
  const since = () => new Error(`${path} has been written in since`)
  if (![after, before].some((words) => unixLines(words) === unixLines(there))) throw since()
  await first?.()
  const { kind } = await changeText(ws, path, turned(after, before), { cause: null })
  if (kind === 'left') throw since()
}
export function undoOf(changes: readonly Rewrote[]): Replaced {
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
type Named = Extract<FileAction, { kind: 'move' | 'rename' }>
type Went = Goer & { action: Named; chatsBack?: () => Promise<void> }
function apart(steps: readonly Named[]): Named[][] {
  const runs: Named[][] = []
  let [ends, over] = [new Set<string>(), new Set<string>()]
  for (const step of steps) {
    const now = [step.from, step.to].map((path) => pathKey(path))
    const above = now.flatMap(andAbove)
    const run = runs.at(-1)
    const meets = now.some((path) => over.has(path)) || above.some((path) => ends.has(path))
    if (run && !meets && !(step.relinks?.length && run.some((one) => one.relinks?.length))) run.push(step)
    else {
      runs.push([step])
      ;[ends, over] = [new Set(), new Set()]
    }
    for (const path of now) ends.add(path)
    for (const path of above) over.add(path)
  }
  return runs
}
async function putNames(ws: PutsBack, actions: readonly Named[]): Promise<FileStep[]> {
  const left = new Map<Named, FileStep>(actions.map((action) => [action, action]))
  const spaces = actions.some(({ carries }) => carries) ? await import('./moving-space') : null
  const put = async (ats: readonly (string | null)[]) => {
    const there = actions.flatMap((action, i): Went[] => {
      const from = ats[i]
      return from ? [{ action, from, to: action.from, kind: action.folder ? 'folder' : 'file' }] : []
    })
    const ready = async (one: Went): Promise<Went> => {
      const { action, from, to } = one
      if (action.carries) spaces?.followsTo(to)
      return action.kind === 'move' ? { ...one, chatsBack: await services().chatsCarried(from, folderOf(to)) } : one
    }
    const { went: goers } = await each(there, ready)
    const froms = goers.map(({ from }) => from)
    if (goers.some(({ action }) => action.kind === 'move')) await ws.savedUnder(froms)
    const lands = async () => {
      const ended = await ws.renamedOnDisk(goers)
      await each(ended.left, async (one) => one.chatsBack?.())
      const { went } = ended
      if (!went.length) return went
      const back = went.length === actions.length ? actions.flatMap(({ relinks = [] }) => relinks) : []
      await ws.retargetAll(went, { moved: true, back }).catch((error: unknown) => {
        log('warn', `undo: the links to ${went[0]?.to} are not turned back - ${String(error)}`)
      })
      await ws.filesMoved(went, {}, null)
      return went
    }
    const tos = goers.map(({ to }) => to)
    for (const { action, from, to } of await inFlight(tos, () => ws.holdingUnder(froms, lands))) {
      left.delete(action)
      const wrote = (action.wrote ?? []).map((one) => ({ ...one, path: movedTo(one.path, from, to) ?? one.path }))
      const words = await putWordsBack(ws, undoOf(wrote))
      if (words) left.set(action, words)
      if (action.nests) await invoke('remove_empty_folder', { path: folderOf(from) }).catch(quietly)
      if (action.carries) await spaces?.tabsFollow(to)
    }
  }
  await ws.fileOps
    .holdingAll(
      actions.map((action) => () => action.to),
      put,
    )
    .catch((error: unknown) => log('warn', `undo: ${left.size} names not taken back - ${String(error)}`))
  return [...left.values()]
}
const unmerge = (ws: PutsBack, action: Extract<FileAction, { kind: 'merge' }>) =>
  asOne(action.into, async () => {
    const { from: was, fromContent: content, into, intoContent, intoAfter, back } = action
    const others = (path: string) => !samePath(path, into) && !samePath(path, was)
    let from = was
    let relinks = action.relinks.filter((one) => others(one.path))
    const { edits, ...half } = turnBack({ path: into, before: intoContent, after: intoAfter })
    const note = () =>
      noted({
        from: into,
        was: half.was,
        to: from,
        says: saidBesideLinks(content),
        cut: edits,
        links: relinks.map(turnBack),
      })
    await saysAgain(ws, into, intoAfter, intoContent, async () => {
      note()
      const there = await look(was)
      if (there.kind === 'text' && unixLines(there.text) === unixLines(content))
        return ws.fileCame(was, 'file', back, undefined, null)
      from = await putBack(ws, { kind: 'delete', path: was, content, back })
      if (samePath(from, was)) return
      relinks = []
      note()
    })
    const left = await putWordsBack(ws, undoOf(relinks))
    const restored = relinks.filter((one) => !left?.notes.some((note) => samePath(note.path, one.path)))
    const only = action.relinked.filter(others).filter((path) => !restored.some((one) => samePath(one.path, path)))
    if (only.length) await ws.retarget(into, from, { only })
  })
const uncarve = (ws: PutsBack, action: Extract<FileAction, { kind: 'split' | 'extract' }>) =>
  asOne(action.created, async () => {
    const { from, fromContent, created, createdContent } = action
    const others = (path: string) => !samePath(path, from) && !samePath(path, created)
    const relinks = action.relinks.filter((one) => others(one.path))
    const untouched = await stillSaying(ws, created, createdContent)
    if (untouched)
      noted({
        from: created,
        was: wordsHash(createdContent),
        to: from,
        says: saidBesideLinks(fromContent),
        cut: null,
        links: relinks.map(turnBack),
      })
    await saysAgain(ws, from, action.fromAfter, fromContent)
    if (untouched) {
      await removeTaking(created, untouched)
      await ws.fileGone(created, 'file')
    }
    return putWordsBack(ws, undoOf(relinks))
  })
