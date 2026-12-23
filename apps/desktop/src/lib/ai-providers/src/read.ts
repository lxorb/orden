import { isRecord, isString } from '../../platform/src/api'
import type { Effort } from './chat/types'

export const record = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {})
export const text = (value: unknown): string => (isString(value) ? value : '')
export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
export const SCALE: readonly Effort[] = ['auto', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
export const isEffort = (value: unknown): value is Effort => (SCALE as readonly unknown[]).includes(value)
export function effortsOf(words: Iterable<unknown>): Effort[] {
  const said = new Set(words)
  return SCALE.filter((one) => one === 'auto' || said.has(one) || (one === 'off' && said.has('none')))
}
