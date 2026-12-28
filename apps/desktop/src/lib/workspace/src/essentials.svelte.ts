import type { Bookmark, Entry, OpenHow } from '@orden/contracts'
import { chorded } from '../../ui-kit/src/api'
import type { Dropped, Kept } from './landing'
import { moving } from './list-landing.svelte'
import { workspace } from './workspace.svelte'
import { canWriteAt } from '../../sharing/src/api'
import { folderOf, insideSpace, samePath } from '../../platform/src/api'
import { MOST_BOOKMARKS } from '@orden/sync-core'
import { sameBookmark } from '../../space-kept/src/api'
import { isUnsaved, type Tab } from '../../documents/src/api'

class Landing {
  at = $state<number | null>(null)
  after = $state(false)
  over(at: number, after: boolean) {
    if (this.at === at && this.after === after) return
    this.at = at
    this.after = after
  }
  clear() {
    this.at = null
  }
}
export const landing = new Landing()
export function aim({ beside, after, inGrid }: Kept, mark: Bookmark | null) {
  const from = workspace.bookmarks.indexOf(mark)
  const at = beside ? workspace.bookmarks.indexOf(beside) : workspace.bookmarks.list.length
  if (at === null) landing.clear()
  else landing.over(at, inGrid ? after : from !== null && from < at)
}
export function landedBeside(kept: Kept, mark: Bookmark | null): { at: number; after: boolean } | null {
  aim(kept, mark)
  const { at, after } = landing
  landing.clear()
  return at === null ? null : { at, after }
}
export function leaving(event: DragEvent) {
  const into = event.relatedTarget
  if (!(into instanceof Node) || !(event.currentTarget as HTMLElement).contains(into)) {
    landing.clear()
  }
}
function keepRows(rows: readonly string[], at: number, entry: (path: string) => Entry | undefined) {
  const marks = rows
    .map(entry)
    .filter((one): one is Entry => one !== undefined)
    .map((one) => workspace.bookmarks.forEntry(one))
    .filter((mark): mark is Bookmark => mark !== null)
  place(marks, at)
}
export function landed(
  { kept }: Dropped,
  { rows, mark }: { rows: readonly string[]; mark: Bookmark | null },
  entry: (path: string) => Entry | undefined,
) {
  const to = kept && landedBeside(kept, mark)
  if (!to) return
  const { at, after } = to
  const from = workspace.bookmarks.indexOf(mark)
  if (from === null) keepRows(rows, after ? at + 1 : at, entry)
  else workspace.bookmarks.move(from, slotFor(from, at, after))
}
export function placed(held: readonly Bookmark[], marks: readonly Bookmark[], at: number) {
  const coming = (one: Bookmark) => marks.some((mark) => sameBookmark(one, mark))
  const rest = held.filter((one) => !coming(one))
  const into = Math.max(0, Math.min(at, held.length))
  const ahead = into - held.slice(0, into).filter(coming).length
  const come = marks
    .filter((mark, index) => marks.findIndex((other) => sameBookmark(mark, other)) === index)
    .slice(0, MOST_BOOKMARKS - rest.length)
  return [...rest.slice(0, ahead), ...come, ...rest.slice(ahead)]
}
export function place(marks: readonly Bookmark[], at: number) {
  const root = workspace.activeSpace?.root
  if (!marks.length || root === undefined) return
  keepAs(root, placed(workspace.bookmarks.of(root), marks, at))
}
export const keepable = (tab: Tab): boolean => isUnsaved(tab.note) && !tab.inPrivate && !tab.nowhere
export async function keepUnsaved(tab: Tab, at: number): Promise<string | null> {
  const root = workspace.activeSpace?.root
  if (root === undefined || !keepable(tab) || workspace.bookmarks.of(root).length >= MOST_BOOKMARKS) return null
  const path = await workspace.save(tab, root)
  const mark = path === null ? null : workspace.bookmarks.forEntry({ path, is_dir: false })
  if (mark) place([mark], at)
  return path
}
function keepAs(root: string, after: Bookmark[]) {
  const before = [...workspace.bookmarks.of(root)]
  moving(() => workspace.bookmarks.put(root, after))
  workspace.undone.record({ kind: 'keep', root, before, after })
}
export async function unkeepInto(mark: Bookmark, folder: string) {
  const root = workspace.rootHolding(folder)
  if (root === null || mark.kind !== 'note') return
  const path = insideSpace(root, mark.path)
  const moves = !samePath(folderOf(path), folder)
  if (moves && !(canWriteAt(path) && canWriteAt(folder))) return
  await workspace.undone.batch(async () => {
    keepAs(
      root,
      workspace.bookmarks.of(root).filter((one) => !sameBookmark(one, mark)),
    )
    if (moves) await workspace.move(path, folder)
  })
  if (!samePath(folder, root)) workspace.device.expand(folder)
}
export function along(key: string, tile: HTMLElement): boolean {
  if (key !== 'ArrowRight' && key !== 'ArrowLeft') return false
  const all = [...(tile.parentElement?.parentElement?.querySelectorAll<HTMLElement>('.tile') ?? [])]
  const next = all[all.indexOf(tile) + (key === 'ArrowRight' ? 1 : -1)]
  next?.focus()
  return next !== undefined
}
export function gridKey(event: KeyboardEvent) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  if (chorded(event) || event.shiftKey) return
  const grid = event.currentTarget as HTMLElement
  const all = [...grid.querySelectorAll<HTMLElement>('.tile')]
  const at = all.findIndex((one) => one === event.target)
  if (at < 0) return
  event.preventDefault()
  event.stopPropagation()
  const down = event.key === 'ArrowDown'
  const next = stepInGrid(at, all.length, columnsOf(all.map((one) => one.offsetTop)), down)
  if (next !== null) all[next]?.focus()
  else if (down) grid.parentElement?.querySelector<HTMLElement>('.row')?.focus()
}
export function slotFor(from: number | null, target: number, after: boolean): number {
  const at = from !== null && target > from ? target - 1 : target
  return at + (after ? 1 : 0)
}
export function stepInGrid(at: number, count: number, columns: number, down: boolean): number | null {
  const next = at + (down ? columns : -columns)
  if (next >= 0 && next < count) return next
  const row = Math.floor(at / columns)
  return down && row < Math.floor((count - 1) / columns) ? count - 1 : null
}
export function columnsOf(tops: readonly number[]): number {
  const [first] = tops
  return first === undefined ? 1 : Math.max(1, tops.filter((top) => top === first).length)
}
interface Held {
  essential: string | null
  paneId: string
}
export function essentialTab<T extends Held>(
  tabs: readonly T[],
  path: string,
  shown: (paneId: string) => boolean,
): T | undefined {
  return tabs.find((one) => one.essential !== null && samePath(one.essential, path) && shown(one.paneId))
}
export function released<T extends Held>(tabs: readonly T[], kept: readonly string[]): T[] {
  return tabs.filter((one) => one.essential !== null && !kept.some((path) => samePath(path, one.essential)))
}
export function openEssential(path: string): Promise<void> {
  opening = split() ? keepAsTab(path).then(() => undefined) : showEssential(path)
  return opening
}
function split(): boolean {
  return workspace.panes.count > 1 && workspace.panes.fills === null
}
let opening: Promise<void> = Promise.resolve()
async function showEssential(path: string) {
  const ws = workspace
  const held = essentialTab(ws.tabs, path, (paneId) => ws.panes.at(paneId) !== null)
  if (held) {
    ws.activate(held.id)
    return
  }
  const open = ws.opened.at(path)
  const web = open?.kind === 'web' ? ws.tabHere((one) => one.note === open) : null
  if (web) {
    ws.stand(web, path)
    ws.activate(web.id)
    return
  }
  if (open) {
    ws.secondView(open, {}, path)
    return
  }
  ws.essentialsComing.push(path)
  try {
    await ws.openEntry(path, { activate: true })
  } finally {
    const left = ws.essentialsComing.indexOf(path)
    if (left >= 0) ws.essentialsComing.splice(left, 1)
  }
}
export async function keepAsTab(path: string): Promise<string | null> {
  await opening.catch(() => undefined)
  const ws = workspace
  const held = essentialTab(ws.tabs, path, (paneId) => ws.panes.at(paneId) !== null)
  if (!held) {
    await openInStrip(path, {})
    return ws.activeTabId
  }
  ws.stand(held, null)
  ws.activate(held.id)
  return held.id
}
export async function openInStrip(path: string, how: OpenHow) {
  const ws = workspace
  const open = ws.opened.at(path)
  const inStrip = ws.tabs.some((one) => one.essential === null && one.note === open && ws.panes.at(one.paneId))
  if (open && !inStrip) ws.secondView(open, how)
  else await ws.openEntry(path, how)
}
export function kept() {
  const root = workspace.activeSpace?.root
  if (root === undefined) return
  const files = workspace.essentialsOf(root)
  const shown = workspace.tabs.filter((one) => workspace.panes.at(one.paneId) !== null)
  for (const one of released(shown, files)) workspace.stand(one, null)
}
