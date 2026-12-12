import { WriteRefused } from '@orden/contracts'
import { SHARED_TO_READ } from './workspace.svelte'

export async function asked<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run()
  } catch (error: unknown) {
    if (!(error instanceof WriteRefused)) throw error
    const { gateNote } = await import('./notices.svelte')
    gateNote.show(SHARED_TO_READ)
    return null
  }
}
