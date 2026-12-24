import { isRecord } from '../../platform/src/api'
import { list, type Said, text } from './said'
import type { Sidebar } from './sidebar'
import { BOOKMARKS, containerOf, dateAt, Made, shownEntry, siteMark, WORDS } from './sidebar-made'

const ROOTS: [string, string][] = [
  ['toolbar_____', WORDS.toolbar],
  ['menu________', WORDS.menu],
  ['unfiled_____', WORDS.other],
  ['mobile______', WORDS.mobile],
]
const TAGS = 'tags________'
export function firefoxSidebar(session: unknown, bookmarks: unknown, name: string): Sidebar {
  const made = new Made()
  if (isRecord(session)) {
    const open = readWindows(session, made)
    readSaved(list(session.savedGroups), open, made)
  }
  if (isRecord(bookmarks)) readBookmarks(bookmarks, made)
  return made.sidebar(name)
}
function readWindows(session: Said, made: Made): Set<string> {
  const open = new Set<string>()
  const windows = list(session.windows).filter((one) => !one.isPrivate && !one.isPopup)
  for (const window of windows) {
    const groups = new Map<string, string>()
    for (const group of list(window.groups)) {
      const id = text(group.id)
      if (!id) continue
      groups.set(id, text(group.name) ?? WORDS.group)
      open.add(id)
    }
    for (const tab of list(window.tabs)) {
      const page = pageOf(tab)
      if (!page) continue
      const group = text(tab.groupId) ?? ''
      const named = groups.get(group)
      if (named !== undefined) made.folder(`group:${group}`, named, null)
      const pinned = tab.pinned === true
      made.tab({ ...page, pinned, essential: pinned, folder: named === undefined ? null : `group:${group}` })
    }
  }
  return open
}
function readSaved(saved: Said[], open: Set<string>, made: Made) {
  for (const group of saved) {
    const id = text(group.id)
    if (!id || open.has(id)) continue
    made.folder('saved', WORDS.savedGroups, null)
    made.folder(`saved:${id}`, text(group.name) ?? WORDS.group, 'saved')
    for (const one of list(group.tabs)) {
      const page = pageOf(isRecord(one.state) ? one.state : one)
      if (page) made.tab({ ...page, folder: `saved:${id}` })
    }
  }
}
function pageOf(tab: Said): { title: string; url: string; icon: string | null; container: number } | null {
  const entry = shownEntry(tab)
  const url = text(entry?.url) ?? text(tab.userTypedValue)
  if (!url) return null
  return { title: text(entry?.title) ?? url, url, icon: siteMark(tab.image), container: containerOf(tab.userContextId) }
}
const ROOT_NAMES: Record<string, string> = {
  toolbarFolder: 'toolbar_____',
  bookmarksMenuFolder: 'menu________',
  unfiledBookmarksFolder: 'unfiled_____',
  mobileFolder: 'mobile______',
  tagsFolder: TAGS,
}
const rootOf = (node: Said): string | null => ROOT_NAMES[text(node.root) ?? ''] ?? text(node.guid)
type Spacing = (guid: string | null, around: string) => string
export function readBookmarks(root: Said, made: Made, spacing: Spacing = (_, around) => around) {
  const roots = list(root.children).filter((one) => rootOf(one) !== TAGS)
  const known = ROOTS.flatMap(([guid, name]) => {
    const node = roots.find((one) => rootOf(one) === guid)
    return node ? [{ node, name }] : []
  })
  const others = roots
    .filter((one) => !known.some(({ node }) => node === one))
    .map((node) => ({ node, name: text(node.title) ?? WORDS.other }))
  for (const { node, name } of [...known, ...others]) {
    const steps = [BOOKMARKS, { key: `bookmark:${rootOf(node) ?? name}`, name }]
    const read = (one: Said, around: string) => ({
      title: text(one.title),
      url: kindOf(one) === BOOKMARK ? text(one.uri) : null,
      added: dateAt(Number(one.dateAdded) / 1000),
      key: text(one.guid),
      space: spacing(text(one.guid), around),
      ...(kindOf(one) === FOLDER ? { inside: list(one.children) } : {}),
    })
    made.marks(list(node.children), steps, read, spacing(text(node.guid), made.space))
  }
}
const BOOKMARK = 1
const FOLDER = 2
const KINDS: Record<string, number> = { 'text/x-moz-place': BOOKMARK, 'text/x-moz-place-container': FOLDER }
const kindOf = (node: Said): unknown => node.typeCode ?? KINDS[text(node.type) ?? '']
