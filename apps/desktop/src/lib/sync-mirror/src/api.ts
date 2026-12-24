import { account } from '../../accounts/src/api'
export { type Answer, type Clash, type ConflictRule, conflictRule, DEFAULT_RULE } from './conflicts'
export {
  backHere,
  decidedHere,
  type Mirror,
  MIRRORS_KEY,
  mirrorsFor,
  type Moving,
  newMirror,
  readMirror,
  removedHere,
  savedRecord,
  type Tracked,
  type Untold,
} from './mirror'
export type { Joined, Waiting } from './pass'
export { record } from './record.svelte'
export type { Folded } from './web-copies'
export const notePass = () => import('./pass')
export const formerAsides = () => import('./former-aside')
export const ancestry = () => import('./ancestry')
export const returning = () => import('./returning')
export const settling = () => import('./settling')
export const mirrorHolding = () => import('./holding')
export const writingDown = () => import('./write-down')
if ('settling' in account) account.settling.doneBy(async () => (await import('./settling')).settleLocalNotes())
export const parts = () =>
  Promise.all([
    import('./ancestry'),
    import('./former-aside'),
    import('./holding'),
    import('./meeting'),
    import('./merging'),
    import('./pass'),
    import('./returning'),
    import('./settling'),
    import('./write-down'),
  ])
