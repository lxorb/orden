import { WriteRefused } from '@orden/contracts'
import { stands } from '../../platform/src/api'
import { SHARED_TO_READ } from './workspace.svelte'

export async function asked<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run()
  } catch (error: unknown) {
    if (!(error instanceof WriteRefused)) throw error
    if (error.why === 'unclear') {
      stands(false, 'a write names its place plainly')
      return null
    }
    const { gateNote } = await import('./notices.svelte')
    gateNote.show(SHARED_TO_READ)
    return null
  }
}
