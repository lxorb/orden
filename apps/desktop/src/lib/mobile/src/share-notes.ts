import type { Shared } from '@orden/contracts'
import { shareShown } from '../../share-sheet/src/api'
import { workspace } from '../../workspace/src/api'
import NotesShare from './NotesShare.svelte'

export type Land = (chosen: { root: string; into: string; title: string }) => Promise<string | null>
export interface Landed {
  path: string | null
  where: string
}
export async function askNotes(shared: Shared, bytes: ReadonlyMap<number, Uint8Array>, land: Land): Promise<void> {
  const { askOver, sayShared } = await shareShown()
  const landed = await askOver(NotesShare, { shared, bytes, land })
  const path = landed?.path
  if (path) sayShared(`Saved to ${landed.where}`, () => void workspace.open(path).catch(() => undefined))
}
