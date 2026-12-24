import { quietly } from '../../platform/src/api'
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
  const { askOver, sayShared, showOver } = await shareShown()
  const landed = await askOver<Landed>((asking) => showOver(NotesShare, { shared, bytes, land, ...asking }))
  const path = landed?.path
  if (path) sayShared(`Saved to ${landed.where}`, () => void workspace.open(path).catch(quietly))
}
