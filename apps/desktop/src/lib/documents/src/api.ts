export {
  type DocumentStart,
  holdsWords,
  NoteDoc,
  opening,
  Tab,
  type TabKind,
  UNTITLED,
  unixLines,
} from './documents.svelte'
export { draftFile, fileNamed, hasWords, isDraft, isUnsaved, offeredName } from './drafts'
export { type Across, downFor, fetchAcross, meetAcross, oweTo, refusedSave, writeEdited, wroteHere } from './in-turn'
export { OpenDocuments, secondWebTabs } from './open'
export { holdsRetiredTab, isRetiredChat, isRetiredTab } from './retired-tabs'
export { countText } from './counts'
export { type Heading, headingAt, lineOf, lineOfHeading, scanHeadings } from './outline'
export { moveSection, movesSection } from './sections'
