import { holdWhenFree } from '../../platform/src/api'

const LEADER = 'orden-sync'
export interface Leadership {
  release(): void
}
export async function leadSync(signal?: AbortSignal, account = ''): Promise<Leadership | null> {
  const release = await holdWhenFree(`${LEADER}:${account}`, signal)
  return release && { release }
}
