import { compile } from './expr/compile'
import { type Scope, truthy } from './expr/runtime'
import { isPlain, word } from './plain'
import type { Filter } from './types'

type Test = (scope: Scope) => boolean
function compileOne(filter: Filter): Test {
  if (typeof filter === 'string') {
    const run = compile(filter)
    return (scope) => {
      try {
        return truthy(run(scope))
      } catch {
        return false
      }
    }
  }
  if ('and' in filter) return compileFilters(...filter.and)
  const tests = ('or' in filter ? filter.or : filter.not).map(compileOne)
  return (scope) => tests.some((test) => test(scope)) === 'or' in filter
}
export function compileFilters(...filters: (Filter | undefined)[]): Test {
  const tests = filters.filter((one) => one !== undefined).map(compileOne)
  return (scope) => tests.every((test) => test(scope))
}
export function readFilter(raw: unknown): Filter | null {
  if (!isPlain(raw)) return word(raw) ?? null
  const [[key, value] = [], ...more] = Object.entries(raw)
  if (more.length || (key !== 'and' && key !== 'or' && key !== 'not') || !Array.isArray(value)) return null
  const members = value.map(readFilter).filter((one) => one !== null)
  return members.length === value.length ? ({ [key]: members } as Filter) : null
}
