import { onceLoaded, pressLoaded } from '@orden/contracts'
import { hostsTrackedBy, onHostsRead } from '@orden/scan/web-address'
import { createSubscriber } from 'svelte/reactivity'
export { carryKeys, formerKeysGone } from './former-keys'
import { invoke } from './tauri'

hostsTrackedBy(createSubscriber((update) => onHostsRead(update)))
export { ASSET_PLACE, assetType } from './asset-route'
export * from './backoff'
export * from './breathe'
export * from './bytes'
export * from './device'
export * from './drag-over'
export * from './inside'
export * from './invariant'
export * from './asked'
export {
  answerFor,
  freed,
  heldForLife,
  heldUntilTaken,
  holdIfFree,
  holdWhenFree,
  ifFree,
  inTurn,
  lockManager,
  locksHere,
  stillHeld,
  whileWaiting,
  type Turn,
  TURN_HUNG_AFTER,
  Unanswered,
} from './locks'
export { collectErrors, log, recentLog, SHARED_TO_READ, tokensOut } from './log'
export * from './mime'
export * from './motion'
export * from './naming'
export {
  addressed,
  copyName,
  draftName,
  endingOf,
  isReserved,
  nameFromContent,
  nameFromTitle,
  rowName,
  shownName,
  TITLE_CHARS,
  unturned,
} from '@orden/markdown/note-name'
export * from './on-disk'
export * from './records'
export * from './kept.svelte'
export type { KeyFor, KeyWith, StoredKey } from './keys'
export const storedKinds = () => import('./keys')
export * from './pads'
export * from './share'
export * from './space-paths'
export * from './stored'
export {
  FIRST_SESSION,
  isSession,
  type Keys,
  type Recorded,
  recorded,
  type SessionKey,
  sessionOf,
  slotOf,
  storage,
} from '../../storage/src/api'
export {
  assetPath,
  assetUrl,
  nameAssetsBy,
  closeWindow,
  currentWindow,
  livingWindows,
  windowNumber,
  isThisWindow,
  internal,
  HALF_SPACE,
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
  systemFacts,
} from './tauri'
export * from './timing'
export * from './web-paths'
export * from './note-files'
export { followed, type Following, oneLandingAt, oneWriteAt, type Said, Windows, windows } from './windows'
export * from './region'
export { giveTabShown, heldWhileShown, loadedFor, onceHidden, until, whileShown } from './shown.svelte'
export * from './tab-room'
export * from './mobile-bridge'
export * from './handed'
export * from './reload'
const handingOut = onceLoaded(() => import('./hand-out'))
export const handOut = (name: string, blob: Blob): Promise<boolean | null> =>
  pressLoaded(handingOut).then((one) => one.handOut(name, blob))
export const printOut = (page: string | Blob, paper?: { width: number; height: number; landscape: boolean }) =>
  handingOut().then((one) => one.printOut(page, paper))
export { startInsets, tintSystemBars } from './insets'
export * from './trace'
export const iCloud = () => import('./icloud-placeholder')
export * from './images'
export const takeKeyboard = (): Promise<void> => invoke('take_keyboard').catch(() => undefined)
export * from './keyboard'
export const stallWatch = () => import('./stalls')
export const secrets = () => import('./secrets')
export * from './reached'
export * from './root-there'
export * from './writes'
const vault = () => import('./vault')
export const isVault = async (root: string) => (await vault()).isVault(root)
export const vaultTemplates = async (root: string) => (await vault()).vaultTemplates(root)
export const parts = () =>
  Promise.all([
    import('./hand-out'),
    import('./icloud-placeholder'),
    import('./keys'),
    import('./secrets'),
    import('./stalls'),
    import('./vault'),
    import('../../windows/src/api'),
    import('@noble/hashes/sha2.js'),
  ])
