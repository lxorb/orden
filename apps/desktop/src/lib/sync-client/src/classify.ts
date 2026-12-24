import type { Times } from '@orden/sync-core'
import { Asking } from '../../asking/src/api'
import { judge, type Judged, type Shape } from './kinds'

export interface Judging {
  shape: Shape
  base: string
  local: string
  remote: string
  times: Times
  merged?: string
}
export type Classify = (judging: Judging) => Promise<Judged>
export const inline: Classify = (one) =>
  Promise.resolve(judge(one.shape, one.base, one.local, one.remote, one.times, one.merged))
export const LARGE = 64 * 1024
export function classifier(): Classify {
  const worker = new Asking<Judged>(
    () => new Worker(new URL('./classify-worker.ts', import.meta.url), { type: 'module' }),
  )
  return async (one) => {
    const large = one.base.length + one.local.length + one.remote.length >= LARGE
    return (large ? await worker.ask(one) : null) ?? inline(one)
  }
}
