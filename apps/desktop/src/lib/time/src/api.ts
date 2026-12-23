import { startTimer, stopTimer } from './commands'
import { openTime } from './open'
export { trackingMenu } from './menu'
export { openTime }
export { time } from './time.svelte'
export { APP_ICONS } from './app-icons.svelte'
export type { Activity, Span } from './records'
export type { Step } from './store.svelte'
export {
  mergeBlocks,
  rangeTotals,
  splitBlock,
  moveBlock,
  placeBlock,
  removeBlock,
  resizeBlock,
  setActivity,
  takesTime,
  notSet,
  unset,
  type Write,
} from './schedule'
export const timeAgentVerbs = () => import('./agent').then((one) => one.timeVerbs)
export const wakeTime = () => import('./start.svelte').then(() => undefined)
export const loadTimePanel = () => import('./TimePanel.svelte')
export const loadTimeTab = () => import('./TimeTab.svelte')
export const timeCommands = {
  'time.tab': () => void openTime(),
  'time.start': startTimer,
  'time.stop': stopTimer,
}
