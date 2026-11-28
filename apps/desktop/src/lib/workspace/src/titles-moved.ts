import { oneEdit } from '@orden/markdown/edits'
import { bodyFor } from '@orden/markdown/note-name'
import { nameOf, shownName } from '../../platform/src/api'
import type { HoldsNotes } from './note-text'
import { keepMarked, type MarksNotes, type Rewrite, rewriteOnce } from './setext'

export const TITLES_MOVED = 'orden:titles-moved'
export const TITLES_KEY = 'titled'
const TITLES: Rewrite = {
  done: TITLES_MOVED,
  key: TITLES_KEY,
  query: { kind: 'regex', source: '(?:^|\\n)# +\\S', fold: false },
  edits(path, before) {
    const edit = oneEdit(before, bodyFor(shownName(nameOf(path)), before))
    return Promise.resolve(edit ? [edit] : [])
  },
}
export const moveTitles = (ws: HoldsNotes & MarksNotes, root: string, signedIn: () => boolean, waits?: number) =>
  rewriteOnce(ws, root, signedIn, TITLES, waits)
export const keepTitlesMarked = (ws: HoldsNotes & MarksNotes, root: string): void => keepMarked(ws, root, TITLES)
