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
  runsBy,
  sidebarKey,
  used,
} from './undo.svelte'
export const joinLast = async (undone: FileActions): Promise<boolean> => (await import('./undo-join')).joinLast(undone)
export const gatherLast = async (undone: FileActions): Promise<boolean> =>
  (await import('./undo-join')).gatherLast(undone)
