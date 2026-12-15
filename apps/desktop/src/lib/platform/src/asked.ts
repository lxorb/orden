import { sayNotice, WriteRefused } from '@orden/contracts'
import { stands } from './invariant'

export const SHARED_TO_READ = 'This folder is shared with you to read'
const plain = (error: unknown) => !(error instanceof WriteRefused && error.why === 'unclear')
export async function asked<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run()
  } catch (error: unknown) {
    if (!(error instanceof WriteRefused)) throw error
    if (stands(plain(error), 'a write names its place plainly')) sayNotice(SHARED_TO_READ)
    return null
  }
}
export function quietly(error: unknown): undefined {
  stands(plain(error), 'a write names its place plainly')
  return undefined
}
