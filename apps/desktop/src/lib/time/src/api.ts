import { startTimer, stopTimer } from './commands'
import { openTime } from './open'
export { trackingMenu } from './menu'
export { openTime }
export { time } from './time.svelte'
export { APP_ICONS } from './app-icons.svelte'
export type { Activity, Span } from './records'
export type { Step } from './store.svelte'
export {
  dayTotals,
  type DayTotals,
  mergeBlocks,
  NOT_SET_LEAST,
  rangeTotals,
  type RangeTotals,
  splitBlock,
  moveBlock,
  placeBlock,
  removeBlock,
  resizeBlock,
  setActivity,
  type Slice,
  takesTime,
  type Stretch,
  notSet,
  unset,
  type Write,
} from './schedule'
export const timeAgentVerbs = () => import('./agent').then((one) => one.timeVerbs)
export const wakeTime = () => import('./start.svelte').then(() => undefined)
export const loadTimePanel = () => import('./TimePanel.svelte')
export const loadTimeTab = () => import('./TimeTab.svelte')
export const loadTrackScreens = () => import('./track/screens')
export const timeCommands = {
  'time.tab': () => void openTime(),
  'time.start': startTimer,
  'time.stop': stopTimer,
}
