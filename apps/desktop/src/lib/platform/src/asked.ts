import { WriteRefused } from '@orden/contracts'
import { stands } from './invariant'
import { toldRefused } from './log'

export async function asked<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run()
  } catch (error: unknown) {
    if (toldRefused(error)) return null
    throw error
  }
}
export function quietly(error: unknown): undefined {
  stands(!(error instanceof WriteRefused && error.why === 'unclear'), 'a write names its place plainly')
  return undefined
}
