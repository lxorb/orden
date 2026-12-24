import type { LeftRecord } from './left-record'

export type Base = 'mine' | 'other' | 'none'
export function baseFor(record: LeftRecord | null, account: string): Base {
  if (!record || !Object.keys(record.spaces).length) return 'none'
  return (record.whose ?? account) === account ? 'mine' : 'other'
}
export function asksOnReturn(base: Base, meets: boolean): boolean {
  return base !== 'mine' && meets
}
export function apartName(name: string, taken: ReadonlySet<string>): string {
  let counter = 2
  while (taken.has(`${name} ${counter}`)) counter += 1
  return `${name} ${counter}`
}
