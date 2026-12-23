export { askCrate, permitted, readersOwn } from './asks'
export {
  type Call,
  count,
  done,
  flag,
  inTime,
  maybe,
  need,
  needScope,
  oneOf,
  ranOut,
  short,
  text,
  writerOf,
} from './call'
export { openedBy } from './front'
export { answerOf, Refused } from './problem'
export {
  docSource,
  judged,
  frontInReach,
  homeOfTab,
  judgedForWriting,
  markdownNote,
  onDisk,
  type Place,
  placeFor,
  placeOf,
  agentReach,
  bytesAt,
  reachable,
  readable,
  reachesSpace,
  sharedSource,
  tabsInReach,
  writableAt,
} from './spaces'
export { readerPort, stopRefused, threadOf, untilStopped } from './stopping'
export { byPath, namedTab, tabsOwnSpace, tabWithId } from './tab-target'
export { gatedBy, type Verb, verbsOf } from './table'
export { onViewSlip } from './view'
