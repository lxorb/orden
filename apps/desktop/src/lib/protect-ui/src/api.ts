export { lockAllEntry, protectEntries } from './entries'
export const parts = () => import('./unlocking')
export const loadLockScreen = () => import('./LockScreen.svelte')
