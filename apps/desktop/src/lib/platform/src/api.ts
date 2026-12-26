import { pressLoaded, untilLoaded } from '@orden/contracts'
import { hostsTrackedBy, onHostsRead } from '@orden/scan/web-address'
import { createSubscriber } from 'svelte/reactivity'
export { carryKeys } from './former-keys'
import { invoke, isDesktop } from './tauri'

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
export * from './on-disk'
export * from './records'
export * from './kept.svelte'
export type { KeyFor, KeyWith, StoredKey } from './keys'
export const storedKinds = () => untilLoaded(() => import('./keys'))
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
export const handOut = (name: string, blob: Blob): Promise<boolean | null> =>
  pressLoaded(() => import('./hand-out')).then((one) => one.handOut(name, blob))
export const printOut = (page: string | Blob, paper?: { width: number; height: number; landscape: boolean }) =>
  import('./hand-out').then((one) => one.printOut(page, paper))
export { startInsets, tintSystemBars } from './insets'
export * from './trace'
export const iCloud = () => import('./icloud-placeholder')
export * from './images'
export const takeKeyboard = (): Promise<void> => invoke('take_keyboard').catch(() => undefined)
export function keyboardOutOfPages(): void {
  if (isDesktop && !document.hasFocus()) void invoke('keyboard_own').catch(() => undefined)
}
export * from './keyboard'
export const stallWatch = () => import('./stalls')
export const secrets = () => import('./secrets')
export * from './reached'
export * from './root-there'
export * from './writes'
const vault = () => untilLoaded(() => import('./vault'))
export const isVault = async (root: string) => (await vault()).isVault(root)
export const vaultTemplates = async (root: string) => (await vault()).vaultTemplates(root)
export const parts = () =>
  Promise.all([
    import('./hand-out'),
    import('./icloud-placeholder'),
    import('./secrets'),
    import('./stalls'),
    import('./vault'),
    import('@noble/hashes/sha2.js'),
  ])
