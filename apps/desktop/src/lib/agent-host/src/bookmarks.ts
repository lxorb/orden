import { shownPath } from '@orden/markdown/shown'
import { BOOKMARK_KINDS, type Bookmark } from '@orden/contracts'
import { bookmarkFault, MOST_BOOKMARKS } from '@orden/sync-core'
import { sameBookmark } from '../../space-kept/src/api'
import { workspace } from '../../workspace/src/api'
import {
  type Call,
  done,
  markdownNote,
  maybe,
  need,
  oneOf,
  permitted,
  placeOf,
  sharedSource,
  short,
} from '../../agent-verbs/src/api'
import { judged, type Place, Refused } from '../../reader-verbs/src/api'
import { entryIn } from './tree'

async function bookmarkOf(call: Call, place: Place): Promise<Bookmark> {
  const query = maybe(call, 'query')
  if (query !== null) return { kind: 'search', path: '', text: short('query', query) }
  const path = judged(place, need(call, 'path'))
  const heading = maybe(call, 'heading')
  if (heading !== null) return { kind: 'heading', path: markdownNote(path), text: heading }
  const entry = await entryIn(place, path)
  if (!entry) throw new Refused('no_such_file', `there is nothing at ${path}`)
  return { kind: entry.is_dir ? 'folder' : 'note', path, text: '' }
}
function shown(mark: Bookmark) {
  return { kind: mark.kind, path: mark.path, text: mark.text }
}
export async function bookmarks(call: Call) {
  const place = placeOf(call)
  const root = place.space.root
  const held = workspace.bookmarks.of(root)
  switch (oneOf('op', need(call, 'op'), ['list', 'add', 'remove'])) {
    case 'list':
      return done(held.map(shown), sharedSource(place))
    case 'add': {
      const mark = await bookmarkOf(call, place)
      const fault = bookmarkFault(mark, BOOKMARK_KINDS)
      if (fault !== null) throw new Refused('bad_arguments', fault)
      const without = () => {
        const now = workspace.bookmarks.of(root)
        if (now.some((one) => sameBookmark(one, mark))) return null
        if (now.length < MOST_BOOKMARKS) return now
        throw new Refused('failed', `a space keeps at most ${MOST_BOOKMARKS} bookmarks`)
      }
      if (without()) await permitted(call, null, `Bookmark ${mark.text || shownPath(mark.path)}`)
      const now = without()
      if (now) workspace.bookmarks.put(root, [...now, mark])
      return done({ ...shown(mark), added: now !== null }, sharedSource(place))
    }
    case 'remove': {
      const mark = await bookmarkOf(call, place).catch(() => null)
      const found =
        held.find((one) => mark !== null && sameBookmark(one, mark)) ??
        held.find(
          (one) =>
            (one.path !== '' && one.path === maybe(call, 'path')) ||
            (one.kind === 'search' && one.text === maybe(call, 'query')),
        )
      if (!found) return done({ removed: false })
      await permitted(call, null, `Take the bookmark ${found.text || shownPath(found.path)} away`)
      workspace.bookmarks.remove(found, root)
      return done({ ...shown(found), removed: true }, sharedSource(place))
    }
  }
}
