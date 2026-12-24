import { asRecord, isRecord } from '../../platform/src/api'
import { list, type Said, text } from './said'
import type { Sidebar } from './sidebar'
import { BOOKMARKS, dateAt, Made, WORDS } from './sidebar-made'
import type { SnssSession } from './snss'

const ROOTS: [string, string][] = [
  ['bookmark_bar', WORDS.bar],
  ['other', WORDS.other],
  ['synced', WORDS.mobile],
]
export function chromiumSidebar(
  session: SnssSession | null,
  bookmarks: unknown,
  name: string,
  account: unknown = null,
): Sidebar {
  const made = new Made()
  if (session) readWindows(session, made)
  readBookmarks(
    [account, bookmarks].map((file) => asRecord(asRecord(file).roots)),
    made,
  )
  return made.sidebar(name)
}
function readWindows(session: SnssSession, made: Made) {
  for (const { title, url, pinned, group } of session.windows.flatMap((window) => window.tabs)) {
    const folder = group === null ? null : `group:${group}`
    const named = session.groups.get(group ?? '') ?? ''
    if (folder) made.folder(folder, named || WORDS.group, null)
    made.tab({ title, url, pinned, essential: pinned, folder })
  }
}
const CUSTOM = 'custom_root'
const TRASH = 'trash'
const EPOCH_GAP = 11_644_473_600_000
function readBookmarks(files: Said[], made: Made) {
  const root = (key: string, name: string, node: unknown, file: number) => {
    const read = (one: Said) => {
      const id = text(one.guid) ?? text(one.id)
      return {
        title: text(one.name),
        url: one.type === 'url' ? text(one.url) : null,
        added: dateAt(Number(one.date_added) / 1000 - EPOCH_GAP),
        key: id && `${file}:${id}`,
        ...(one.type === 'folder' ? { inside: list(one.children) } : {}),
      }
    }
    made.marks(list(asRecord(node).children), [BOOKMARKS, { key: `bookmark:${key}`, name }], read)
  }
  for (const [key, name] of ROOTS) for (const [at, roots] of files.entries()) root(key, name, roots[key], at)
  for (const [at, roots] of files.entries()) {
    for (const [key, node] of Object.entries(asRecord(roots[CUSTOM]))) {
      if (key !== TRASH && isRecord(node)) root(`${CUSTOM}:${key}`, text(node.name) ?? WORDS.other, node, at)
    }
  }
}
