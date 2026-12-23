export {
  type DocumentStart,
  holdsWords,
  inEditorCount,
  type Lent,
  NoteDoc,
  opening,
  Tab,
  type TabKind,
  type Unsent,
  UNTITLED,
  unixLines,
} from './documents.svelte'
export { draftFile, fileNamed, hasWords, isDraft, isUnsaved, offeredName } from './drafts'
export { type Across, acrossNow, downFor, fetchAcross, meetAcross, refusedSave, writer, wroteHere } from './in-turn'
export { OpenDocuments, secondWebTabs } from './open'
export { holdsRetiredTab, isRetiredChat, isRetiredTab } from './retired-tabs'
export { countText } from './counts'
export { type Heading, headingAt, headingNames, lineOf, lineOfHeading, scanHeadings } from './outline'
export { moveSection, movesSection } from './sections'
