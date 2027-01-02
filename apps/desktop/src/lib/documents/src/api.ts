export {
  type DocumentStart,
  holdsWords,
  inEditorCount,
  isWordsTab,
  type Lent,
  NoteDoc,
  opening,
  type Place,
  Tab,
  type TabKind,
  type Unsent,
  UNTITLED,
  type WordsTab,
} from './documents.svelte'
export { unixLines } from '@orden/contracts'
export { draftFile, fileNamed, hasWords, isDraft, isUnsaved, offeredName } from './drafts'
export { type Across, acrossNow, downFor, fetchAcross, meetAcross, writer, type Written, wroteHere } from './in-turn'
export { OpenDocuments, secondWebTabs } from './open'
export { countText } from './counts'
export { type Heading, headingAt, headingNames, lineOf, lineOfHeading, movesSection, scanHeadings } from './outline'
export const sectionMoving = () => import('./sections')
export const parts = () => import('./sections')
