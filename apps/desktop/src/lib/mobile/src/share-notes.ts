import type { Shared } from '@orden/contracts'
import { shareShown } from '../../share-sheet/src/api'
import NotesShare from './NotesShare.svelte'

const GONE = 400
export interface NotesChoice {
  root: string
  into: string
  title: string
}
export interface Landed {
  path: string | null
  where: string
}
export async function askNotes(
  shared: Shared,
  bytes: ReadonlyMap<number, Uint8Array>,
  land: (chosen: NotesChoice) => Promise<string | null>,
): Promise<Landed | null> {
  const { showOver } = await shareShown()
  return new Promise((settle) => {
    const close = showOver(NotesShare, {
      shared,
      bytes,
      land,
      onlanded: (one: Landed | null) => {
        settle(one)
        setTimeout(close, GONE)
      },
    })
  })
}
export async function sayNotes(words: string, onopen: () => void): Promise<void> {
  const { sayShared } = await shareShown()
  sayShared(words, onopen)
}
