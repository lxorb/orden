import { hostsTrackedBy, onHostsRead } from '@orden/scan/web-address'
import { createSubscriber } from 'svelte/reactivity'
export { carryKeys } from './former-keys'
import { invoke, isDesktop } from './tauri'

hostsTrackedBy(createSubscriber((update) => onHostsRead(update)))
export { assetType } from './asset-route'
export {
  BEAT_EVERY,
  IDLE_AFTER,
  INPUT_EVERY,
  linkDelay,
  nudgeDelay,
  passing,
  pollDelay,
  PRESENCE_EVERY,
  RECONCILE_INTERVAL,
  roomDelay,
  SAVE_DELAY,
  saveRetryDelay,
} from './backoff'
export { breathe, idle } from './breathe'
export { decoded, fileBytes, fileHash, fromBase64, pageBytes, parseDataUri, sha256, toBase64, wordsHash } from './bytes'
export { appleHandheld, deviceName, speechRecogniser } from './device'
export { insideOnly, namesByShortName } from './inside'
export { stands, type Invariant } from './invariant'
export { asked, quietly } from './asked'
export {
  answerFor,
  freed,
  heldForLife,
  holdIfFree,
  ifFree,
  inTurn,
  locksHere,
  locksWork,
  stillHeld,
  whileWaiting,
  TURN_HUNG_AFTER,
  Unanswered,
} from './locks'
export type { Turn } from './locks'
export { collectErrors, log, recentLog, SHARED_TO_READ, tokensOut } from './log'
export { MIME_TYPES, mimeOfPath, UNKNOWN_TYPE } from './mime'
export { calm, dur, fade, fly, LAYER, scale, slide, stillness } from './motion'
export { extensionOf, faultSaid, nameFault, nameToCommit, nameToWrite } from './naming'
export {
  copyName,
  draftName,
  endingOf,
  isReserved,
  nameFromContent,
  nameFromTitle,
  rowName,
  shownName,
  TITLE_CHARS,
} from '@orden/markdown/note-name'
export { mustRead, onDisk, readDisk, type Standing, takenOnDisk, VAULT_MARK } from './on-disk'
export { filledIn, listTurned, meet, readEach, spacesOf, stepBack, withNewest, withOrWithout, without } from './records'
export { Kept, KeptBySpace, KeptSwitch, KeptText, type Pace, UNLESS_EMPTY } from './kept.svelte'
export type { Folded, Folding } from './records'
export {
  askCase,
  coveredBy,
  folderOf,
  foldsIn,
  insideAnyOf,
  insideItsSpace,
  insideSpace,
  isHiddenPath,
  isMarkdownPath,
  isPicturePath,
  KEPT_HOME,
  keptShaped,
  movedTo,
  isPictureCopy,
  nameOf,
  noteName,
  notePath,
  opensFromOutside,
  pathKey,
  pathKeyAs,
  pathKeys,
  placesOf,
  relativePath,
  relativeTo,
  rootedAt,
  samePath,
  sameSpelling,
  within,
  withinSpace,
  withoutExtension,
  spaceHolding,
} from './space-paths'
export { spaceRelative } from './space-relative'
export {
  amend,
  forget,
  heardElsewhere,
  isBoolean,
  isNumber,
  isRecord,
  isString,
  keep,
  parsed,
  recordOf,
  stored,
  storedText,
  stringList,
} from './stored'
export {
  assetPath,
  assetUrl,
  showAssetsFrom,
  closeWindow,
  currentWindow,
  livingWindows,
  windowNumber,
  internal,
  isDesktop,
  isMobile,
  isNative,
  joinPath,
  openableAddress,
  openExternal,
  openOwn,
  isOwnLink,
  OWN_SCHEMES,
  platform,
  whenScreenGivenBack,
} from './tauri'
export {
  afterQuiet,
  BYTES_WITHIN,
  everyInFront,
  fetchInTime,
  inFront,
  inTime,
  onceAFrame,
  retrying,
  type Retrying,
  oneAtATime,
  until,
  sentQuiet,
  waited,
  whenBack,
  whenReached,
  whenQuiet,
} from './timing'
export type { Later } from './timing'
export {
  basename,
  hiddenUnder,
  isCanvas,
  isMarkdown,
  isPages,
  isPdf,
  join,
  normalise,
  parent,
  safeName,
  spaceOf,
  under,
} from './web-paths'
export {
  answered,
  asRead,
  deletedOver,
  hearNoteWrites,
  keepVersion,
  landedAt,
  look,
  lookThrough,
  picturesBeside,
  readText,
  removedOver,
  removeTaking,
  saidElsewhere,
  writeArrivedOver,
  writeBytesOver,
  writeInTurn,
  writeNoteNew,
  writeNoteOver,
} from './note-files'
export type { Taken } from './note-files'
export { oneWriteAt, windows } from './windows'
export type { Said, Windows } from './windows'
export { dayOf, elapsed, localDate, localNumber, midnightOf, nearestLanguage, region, systemLocale } from './region'
export { giveTabShown, heldWhileShown, onceHidden, whileShown } from './shown.svelte'
export { mountInTab, tabRoom } from './tab-room'
export {
  answer,
  eachHanded,
  frameWord,
  handOutDownloads,
  handsOut,
  heardLinks,
  method,
  NoWord,
  onTheActivity,
  printsOut,
  telling,
  wordSaid,
} from './mobile-bridge'
export type { Handed } from './mobile-bridge'
export { takesHanded } from './handed'
export const handOut = (name: string, blob: Blob): Promise<boolean | null> =>
  import('./hand-out').then((one) => one.handOut(name, blob))
export const printOut = (page: string | Blob, paper?: { width: number; height: number; landscape: boolean }) =>
  import('./hand-out').then((one) => one.printOut(page, paper))
export { startInsets, tintSystemBars } from './insets'
export { identifier } from './identifier'
export { factsOfLaunch, mark, markPainted, sendTrace, watchFirstInput } from './trace'
export const iCloud = () => import('./icloud-placeholder')
export {
  fetchPicturesWith,
  heldPicture,
  holdPicture,
  foldedPath,
  imagePath,
  imageUrl,
  isKeptPicture,
  isRemote,
  markPicture,
  onPicturesMoved,
  pictureBytes,
  pictureNote,
  picturesDrawn,
  picturesMoved,
} from './images'
export const takeKeyboard = (): Promise<void> => invoke<undefined>('take_keyboard').catch(() => undefined)
export function keyboardOutOfPages(): void {
  if (isDesktop && !document.hasFocus()) void invoke('keyboard_own').catch(() => undefined)
}
export { keyboardAway, keyboardBack, keyboardHere } from './keyboard'
export const stallWatch = () => import('./stalls')
export const secrets = () => import('./secrets')
export { forReader, type Reached, reachedAt, staysInItsSpace } from './reached'
export {
  type Absent,
  absentFrom,
  entryOnDisk,
  fileThere,
  judgeDrive,
  judgeRoot,
  kindOnDisk,
  lookedAt,
  type Missed,
  ONE,
  type RootId,
  rootIdentity,
  rootIdOf,
  RootLeft,
  type RootMark,
  type SeenRoot,
  tooMany,
  UNTOLD_ROOT,
} from './root-there'
export { InOrder } from './in-order'
export { invoke, invokeArriving, WRITES } from './writes'
export const isVault = async (root: string) => (await import('./vault')).isVault(root)
export const vaultTemplates = async (root: string) => (await import('./vault')).vaultTemplates(root)
