import { type Entry, webPages } from '@orden/contracts'
import {
  asked,
  nameFromTitle,
  shownName,
  nameOf,
  invoke,
  isDesktop,
  joinPath,
  readDisk,
  readText,
} from '../../platform/src/api'
import { sameSite, settleShortcuts } from '@orden/scan/settle'
import { readWebFile, writeShortcut } from '@orden/scan/shortcut'
import { canWriteAt } from '../../sharing/src/api'
import type { Space } from './workspace.svelte'
import type { ClosedTabs } from '../../session/src/api'
import { type NoteDoc, type Tab, UNTITLED, draftFile } from '../../documents/src/api'
import { changeText, type HoldsOpen, writeNewNote } from '../../file-writes/src/api'
import { services } from './services'

export interface Places extends HoldsOpen {
  readonly spaces: readonly Space[]
  readonly activeSpace: Space | null
  readonly closed: ClosedTabs
  freeName(dir: string, wanted: string): string
  freeNameOnDisk(dir: string, wanted: string): Promise<string>
  showEntry(entry: Entry): void
  freshEntry(path: string, isFolder: boolean): Entry
  loadTree(): Promise<void>
  remember(path: string): void
  scheduleSession(): void
  spaceOf(note: NoteDoc): string | null
  isOpen(path: string): boolean
}
type Claim = (path: string, run: () => Promise<NoteDoc | null>) => Promise<NoteDoc | null>
interface Landing {
  readonly dir: string
  readonly named: string
  readonly over?: boolean
}
async function landsOn(
  ws: Places,
  claim: Claim,
  { note }: Tab,
  { dir, named, over = false }: Landing,
  write: (target: string) => Promise<string | null>,
): Promise<string | null> {
  if (!canWriteAt(dir)) return null
  let name = named
  while (!over) {
    name = await ws.freeNameOnDisk(dir, named)
    if (ws.freeName(dir, name) === name) break
  }
  const target = joinPath(dir, name)
  const kept = await claim(target, async () => {
    const at = await write(target)
    if (at === null) return null
    note.path = at
    note.name = nameOf(at)
    ws.remember(at)
    if (!over) ws.showEntry(ws.freshEntry(at, false))
    await ws.loadTree()
    return note
  })
  return kept === note ? note.path : null
}
export async function keepWeb(ws: Places, claim: Claim, tab: Tab, dir: string, file?: string): Promise<string | null> {
  const page = webPages().of(tab.id)
  const title = file ? shownName(file) : (page.title || tab.name || UNTITLED).trim()
  const named = file ?? `${nameFromTitle(title) ?? UNTITLED}.url`
  const url = page.url ?? tab.address ?? ''
  const over = await holdsSite(ws, joinPath(dir, named), url)
  const words = (own: string | null) => writeShortcut(url, title, new Date(), undefined, page.kept ?? undefined, own)
  return landsOn(ws, claim, tab, { dir, named, over }, async (target) => {
    if (over) {
      const settled = (now: string) => settleShortcuts(target, now, words(readWebFile(target, now)?.own ?? null), true)
      const wrote = await asked(() => changeText(ws, target, settled))
      if (!wrote || wrote.kind === 'left') return null
      tab.note.replace(wrote.after, false)
      return target
    }
    const text = words(await ownFor(tab, url))
    const at = await asked(() => writeNewNote(target, text))
    if (at !== null) tab.note.replace(text, false)
    return at
  })
}
export async function keepTerm(
  ws: Places & { fileCame(path: string, kind: 'file', back: null): Promise<void> },
  claim: Claim,
  tab: Tab,
  dir: string,
  file?: string,
): Promise<string | null> {
  const name =
    shownName(file ?? tab.name)
      .replace(/[\\/]/g, ' ')
      .trim() || UNTITLED
  const words = tab.doc
  return landsOn(ws, claim, tab, { dir, named: `${name}.term` }, async (target) => {
    const at = await asked(() => writeNewNote(target, words))
    if (at !== null) await ws.fileCame(at, 'file', null)
    return at
  })
}
async function ownFor(tab: Tab, url: string): Promise<string | null> {
  if (!tab.apart) return null
  const { copyingOut, freshOwn, ownStore } = await services().webData()
  const own = freshOwn()
  const from = tab.apart
  if (isDesktop) {
    const origins = originOf(url)
    await copyingOut(from, () =>
      invoke('web_copy', {
        from: ownStore(from),
        into: ownStore(own),
        origins: origins ? [origins] : [],
      }),
    ).catch((error: unknown) => {
      console.warn('orden: a saved tab’s web data could not be copied', error)
    })
  }
  return own
}
function originOf(url: string): string | null {
  try {
    const at = new URL(url)
    return at.protocol === 'https:' || at.protocol === 'http:' ? at.origin : null
  } catch {
    return null
  }
}
async function holdsSite(ws: Places, path: string, url: string): Promise<boolean> {
  if (ws.isOpen(path)) return false
  const text = await readText(path)
  const said = text === null ? null : readWebFile(path, text)
  return said !== null && sameSite(said.home ?? said.url, url)
}
export async function trashWords(ws: Places, note: NoteDoc): Promise<void> {
  const own = ws.spaces.find((one) => one.id === note.home) ?? ws.activeSpace
  if (!own) return
  const file = draftFile(note)
  const roots = [own, ws.activeSpace, ...ws.spaces].flatMap((one) => (one ? [one.root] : []))
  const root = roots.find((one) => canWriteAt(joinPath(one, file))) ?? own.root
  const path = joinPath(root, file)
  const entry = await invoke<{ id: string }>('trash_words', { path, content: note.text })
  ws.closed.stack = ws.closed.stack.map((one) =>
    one.draft.share === note.share && one.trashed === undefined ? { ...one, trashed: entry.id } : one,
  )
  ws.scheduleSession()
}
export async function untrash(id: string): Promise<boolean> {
  const held = await readDisk('list_trash')
  if (held.kind === 'unread') return true
  if (held.kind === 'gone' || !held.value.some((one) => one.id === id)) return false
  await invoke('purge_trash', { ids: [id] }).catch(() => undefined)
  return true
}
