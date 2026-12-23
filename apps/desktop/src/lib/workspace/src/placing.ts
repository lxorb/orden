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
  persist(): void
  spaceOf(note: NoteDoc): string | null
  isOpen(path: string): boolean
}
type Claim = (path: string, run: () => Promise<NoteDoc | null>) => Promise<NoteDoc | null>
export async function keepWeb(ws: Places, claim: Claim, tab: Tab, dir: string, file?: string): Promise<string | null> {
  const { canWriteAt } = await import('../../sharing/src/api')
  if (!canWriteAt(dir)) return null
  const pages = webPages()
  const title = file ? shownName(file) : (pages.of(tab.id).title || tab.name || UNTITLED).trim()
  const named = file ?? `${nameFromTitle(title) ?? UNTITLED}.url`
  const page = pages.of(tab.id)
  const url = page.url ?? tab.address ?? ''
  const over = await sameNoteAt(ws, joinPath(dir, named), url)
  let target = over?.path
  while (target === undefined) {
    const name = await ws.freeNameOnDisk(dir, named)
    if (ws.freeName(dir, name) === name) target = joinPath(dir, name)
  }
  const kept = await claim(target, async () => {
    const fresh = (own: string | null) => writeShortcut(url, title, new Date(), undefined, page.kept ?? undefined, own)
    let text: string
    let landed = target
    if (over) {
      const settled = (now: string) => settleShortcuts(target, now, fresh(readWebFile(target, now)?.own ?? null), true)
      const wrote = await asked(() => changeText(ws, target, settled))
      if (!wrote || wrote.kind === 'left') return null
      text = wrote.after
    } else {
      text = fresh(await ownFor(tab, url))
      const made = await asked(() => writeNewNote(target, text))
      if (made === null) return null
      landed = made
    }
    tab.note.path = landed
    tab.note.name = nameOf(landed)
    tab.note.replace(text, false)
    ws.remember(landed)
    if (!over) ws.showEntry(ws.freshEntry(landed, false))
    await ws.loadTree()
    return tab.note
  })
  return kept === tab.note ? tab.note.path : null
}
export async function keepTerm(
  ws: Places & { fileCame(path: string, kind: 'file', back: null): Promise<void> },
  claim: Claim,
  tab: Tab,
  dir: string,
  file?: string,
): Promise<string | null> {
  const { canWriteAt } = await import('../../sharing/src/api')
  if (!canWriteAt(dir)) return null
  const name =
    shownName(file ?? tab.name)
      .replace(/[\\/]/g, ' ')
      .trim() || UNTITLED
  let target: string | undefined
  while (target === undefined) {
    const free = await ws.freeNameOnDisk(dir, `${name}.term`)
    if (ws.freeName(dir, free) === free) target = joinPath(dir, free)
  }
  const at = target
  const words = tab.doc
  const kept = await claim(at, async () => {
    const made = await asked(() => writeNewNote(at, words))
    if (made === null) return null
    tab.note.path = made
    tab.note.name = nameOf(made)
    ws.remember(made)
    ws.showEntry(ws.freshEntry(made, false))
    await ws.fileCame(made, 'file', null)
    await ws.loadTree()
    return tab.note
  })
  return kept === tab.note ? tab.note.path : null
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
async function sameNoteAt(ws: Places, path: string, url: string): Promise<{ path: string; text: string } | null> {
  if (ws.isOpen(path)) return null
  const text = await readText(path)
  const said = text === null ? null : readWebFile(path, text)
  if (text === null || !said || !sameSite(said.home ?? said.url, url)) return null
  return { path, text }
}
export async function trashWords(ws: Places, note: NoteDoc): Promise<void> {
  const own = ws.spaces.find((one) => one.id === note.home) ?? ws.activeSpace
  if (!own) return
  const { canWriteAt } = await import('../../sharing/src/api')
  const file = draftFile(note)
  const roots = [own, ws.activeSpace, ...ws.spaces].flatMap((one) => (one ? [one.root] : []))
  const root = roots.find((one) => canWriteAt(joinPath(one, file))) ?? own.root
  const path = joinPath(root, file)
  const entry = await invoke<{ id: string }>('trash_words', { path, content: note.text })
  ws.closed.stack = ws.closed.stack.map((one) =>
    one.draft.share === note.key && one.trashed === undefined ? { ...one, trashed: entry.id } : one,
  )
  ws.persist()
}
export async function untrash(id: string): Promise<boolean> {
  const held = await readDisk('list_trash')
  if (held.kind === 'unread') return true
  if (held.kind === 'gone' || !held.value.some((one) => one.id === id)) return false
  await invoke('purge_trash', { ids: [id] }).catch(() => undefined)
  return true
}
