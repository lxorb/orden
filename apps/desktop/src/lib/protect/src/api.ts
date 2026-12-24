export { buried, noteBehind, protection } from './protection.svelte'
export type { Protection } from './protection.svelte'
export type { Way } from './ways'
export const hashPassword: typeof import('./password').hashPassword = (...args) =>
  import('./password').then((one) => one.hashPassword(...args))
export const matches: typeof import('./password').matches = (...args) =>
  import('./password').then((one) => one.matches(...args))
export { Relock, unlocks } from './unlocked.svelte'
export const pulled: typeof import('./synced').pulled = (...args) =>
  import('./synced').then((one) => one.pulled(...args))
export const notesOnly = (root: string): Promise<void> => import('./notes-only').then((one) => one.notesOnly(root))
export const parts = () =>
  Promise.all([import('./buried'), import('./notes-only'), import('./password'), import('./synced')])
