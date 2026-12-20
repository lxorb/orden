export type {
  Activity,
  Allowance,
  Disk,
  HostKind,
  MachineHost,
  MachineState,
  SpaceRole,
  Term,
  Typed,
  Typing,
  Watcher,
} from './types'
export { ACTIVITY_EVERY_MS, awake, OFF } from './awake'
export { diskFull, diskNear, diskShare } from './disk'
export { sizeOf } from './size'
export { mayType } from './typing'
export { termOf } from './term'
export {
  accrue,
  budgetLeft,
  ALLOWANCE,
  monthOf,
  near,
  NONE,
  resetAt,
  shares,
  SMALL,
  spend,
  type Usage,
  usedOf,
} from './usage'
