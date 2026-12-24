import { isRecord, isString } from '../../platform/src/api'
import type { Effort } from './chat/types'

export const record = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {})
export const text = (value: unknown): string => (isString(value) ? value : '')
export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
export const number = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0)
type Nothing = undefined | null | false | ''
type Present<T> = { [Name in keyof T]?: Exclude<T[Name], Nothing> }
export const present = <T extends object>(fields: T): Present<T> =>
  Object.fromEntries(
    Object.entries(fields).filter(([, one]) => one !== undefined && one !== null && one !== false && one !== ''),
  ) as Present<T>
export const textIn = (blocks: unknown, between = ''): string =>
  list(blocks)
    .map(record)
    .map((one) => (one.type === 'text' ? text(one.text) : ''))
    .join(between)
export const unbroken = (words: string): string => words.replace(/\p{Surrogate}/gu, '\ufffd')
export const jsonOf = (value: unknown): string =>
  JSON.stringify(value, (_, one: unknown) => (isString(one) ? unbroken(one) : one))
export const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error))
export const SCALE: readonly Effort[] = ['auto', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
export const isEffort = (value: unknown): value is Effort => (SCALE as readonly unknown[]).includes(value)
export function effortsOf(words: Iterable<unknown>): Effort[] {
  const said = new Set(words)
  return SCALE.filter((one) => one === 'auto' || said.has(one) || (one === 'off' && said.has('none')))
}
