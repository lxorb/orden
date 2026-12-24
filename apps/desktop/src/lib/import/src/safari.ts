import { grouped } from '../../link-index/src/api'
import { asRecord } from '../../platform/src/api'
import { list, type Said, text, written } from './said'
import type { Sidebar } from './sidebar'
import { BOOKMARKS, dateAt, Made, WORDS } from './sidebar-made'

export interface SafariFiles {
  bookmarks?: unknown
  tabs?: unknown
  session?: unknown
}
const PINNED = 'TopScopedBookmarkList'
const LOCAL = 'Local'
const PRIVATE = new Set(['private', 'privatepinned'])
const ROOTS: Record<string, string> = { BookmarksBar: WORDS.favorites, BookmarksMenu: WORDS.menu }
const READING_LIST = 'com.apple.ReadingList'
const FOLDER = 1
const TAB = 0
export function safariSidebar(files: SafariFiles, name: string): Sidebar {
  const made = new Made()
  if (Array.isArray(files.tabs)) readTabs(list(files.tabs), made)
  else readSession(asRecord(files.session), made)
  readBookmarks(asRecord(files.bookmarks), made)
  return made.sidebar(name)
}
const DEEPEST = 16
function readTabs(said: Said[], made: Made) {
  const rows = said.filter((one) => one.deleted !== true && typeof one.id === 'number')
  const ids = new Set(rows.map((one) => one.id))
  const inside = grouped(rows, (one) => [String(ids.has(one.parent) ? one.parent : '')])
  const walk = (parent: string, depth: number) => {
    if (depth > DEEPEST) return
    for (const row of inside.get(parent) ?? []) {
      const title = text(row.title) ?? ''
      if (row.type !== FOLDER || title.startsWith('com.apple.') || PRIVATE.has(title.toLowerCase())) continue
      const id = String(row.id)
      const tabs = (inside.get(id) ?? []).filter((one) => one.type === TAB)
      const pinned = title === PINNED
      const folder = pinned || title === LOCAL ? null : `group:${id}`
      if (folder) made.folder(folder, title || WORDS.group, null)
      for (const tab of tabs) page(made, text(tab.title), tab.url, { pinned, essential: pinned, folder })
      if (!pinned) walk(id, depth + 1)
    }
  }
  walk('', 0)
}
function page(
  made: Made,
  title: string | null,
  said: unknown,
  where: { pinned: boolean; essential: boolean; folder?: string | null },
) {
  const url = text(said)
  if (url) made.tab({ title: title ?? '', url, ...where })
}
function readSession(session: Said, made: Made) {
  for (const window of list(session.SessionWindows)) {
    if (window.IsPrivateWindow === true) continue
    for (const tab of list(window.TabStates)) {
      const pinned = tab.IsAppTab === true
      page(made, text(tab.TabTitle), tab.TabURL, { pinned, essential: pinned })
    }
  }
}
function readBookmarks(root: Said, made: Made) {
  const lists = list(root.Children).filter((one) => one.WebBookmarkType === 'WebBookmarkTypeList')
  const read = (node: Said) => ({
    title: text(node.Title) ?? text(asRecord(node.URIDictionary).title),
    url: node.WebBookmarkType === 'WebBookmarkTypeLeaf' ? text(node.URLString) : null,
    added: dateAt(Date.parse(written(asRecord(node.ReadingList).DateAdded))),
    key: text(node.WebBookmarkUUID),
    ...(node.WebBookmarkType === 'WebBookmarkTypeList' ? { inside: list(node.Children) } : {}),
  })
  for (const one of lists.filter((each) => text(each.Title) !== READING_LIST)) {
    const title = text(one.Title)
    const name = ROOTS[title ?? ''] ?? title ?? WORDS.other
    made.marks(list(one.Children), [BOOKMARKS, { key: `bookmark:${text(one.WebBookmarkUUID) ?? name}`, name }], read)
  }
  const reading = lists.find((each) => text(each.Title) === READING_LIST)
  made.marks(list(reading?.Children), [{ key: 'reading', name: WORDS.readingList }], read)
}
