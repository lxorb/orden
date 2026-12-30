import { retried } from '../../ui-kit/src/api'
export { default as FirstScreen } from './FirstScreen.svelte'
export { default as FirstSync } from './FirstSync.svelte'
export { default as PadColumn } from './PadColumn.svelte'
export const loadCopyingIn = retried(() => import('./CopyingIn.svelte'))
export const loadPullMark = retried(() => import('./PullMark.svelte'))
export const loadSizeBadge = retried(() => import('./SizeBadge.svelte'))
export { default as StatusBar } from './StatusBar.svelte'
export const loadStorageWarning = retried(() => import('./StorageWarning.svelte'))
export const loadSyncProgress = retried(() => import('./SyncProgress.svelte'))
