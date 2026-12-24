import type { FileActions } from './undo.svelte'

export {
  type Binning,
  type Copied,
  type FileAction,
  FileActions,
  type FileStep,
  headOf,
  type Kept,
  type Outside,
  type OutsideStep,
  type OutsideTicket,
  type Rewrote,
  runsBy,
  sidebarKey,
  used,
} from './undo.svelte'
export const joinLast = async (undone: FileActions, gathering = false): Promise<boolean> =>
  (await import('./undo-join')).joinLast(undone, gathering)
