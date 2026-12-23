import { expect, test } from 'vitest'

interface Failure {
  file: string
  at: string
  why: string
}
interface Told {
  fresh: Failure[]
  old: Failure[]
  more: (Failure & { lines: string[] })[]
}
interface Held {
  errors?: string[]
  suites?: unknown[]
  tests?: Record<string, unknown>
}
interface Guards {
  failuresOf: (modules: unknown[], unhandled: unknown[]) => Failure[]
  compare: (here: Failure[], base: Failure[]) => Told
}
const { failuresOf, compare } = (await import('../../../scripts/guard-failures.mjs')) as unknown as Guards

const failure = (at: string, why = '') => ({ file: at.split(' ')[0] ?? '', at, why })
const failed = (...why: string[]) => ({ state: 'failed', errors: why.map((message) => ({ message })) })
const suite = (fullName: string, ...why: string[]) => ({ fullName, errors: () => why.map((message) => ({ message })) })
const one = (state: string, { errors = [], suites = [], tests = {} }: Held = {}) => ({
  relativeModuleId: 'test/a.test.ts',
  project: { name: 'node' },
  state: () => state,
  errors: () => errors.map((message) => ({ message })),
  children: {
    allSuites: () => suites,
    allTests: () => Object.entries(tests).map(([fullName, result]) => ({ fullName, result: () => result })),
  },
})

const at = (module: unknown) => failuresOf([module], []).map((held) => held.at)

test('a guard that fails is named by its file, project and test, also where no test of it could run', () => {
  const both = one('failed', { tests: { 'a > b': failed('no'), 'a > c': { state: 'passed' } } })
  expect(failuresOf([both], [])).toEqual([{ file: 'test/a.test.ts', at: 'test/a.test.ts [node] > a > b', why: 'no' }])
  expect(at(one('failed', { errors: ['Cannot find module'] }))).toEqual(['test/a.test.ts [node] > (the file itself)'])
  expect(at(one('failed', { suites: [suite('a', 'beforeAll'), suite('b')] }))).toEqual([
    'test/a.test.ts [node] > a (around its tests)',
  ])
  expect(at(one('pending'))).toEqual(['test/a.test.ts [node] > (the file did not finish)'])
  expect(at(one('passed'))).toEqual([])
  expect(failuresOf([], [{ message: 'Worker exited' }])).toHaveLength(1)
})
test('a failure is new unless the base has one of its name for each time it fails', () => {
  const fresh = (here: string[], base: string[]) =>
    compare(
      here.map((name) => failure(name)),
      base.map((name) => failure(name)),
    ).fresh.map((held) => held.at)
  expect(fresh(['a > old', 'a > new'], ['a > old'])).toEqual(['a > new'])
  expect(fresh(['a > b'], ['a > (the file itself)'])).toEqual(['a > b'])
  expect(fresh(['a > b', 'a > b'], ['a > b'])).toEqual(['a > b'])
  expect(fresh(['a > b'], [])).toEqual(['a > b'])
})
test('an old failure that finds more than on the base is told, whatever the line numbers', () => {
  const found = (...lines: string[]) =>
    ['\u001b[32m- Expected\u001b[39m', '\u001b[31m+ Received\u001b[39m', '- []', '+ [', ...lines, '+ ]'].join('\n')
  const base = [failure('a > b', found('+   "x.ts:12",', '+   "y.ts:3",'))]
  const more = (...lines: string[]) =>
    compare([failure('a > b', found(...lines))], base).more.flatMap((held) => held.lines)
  expect(more('+   "x.ts:14",', '+   "\u001b[31mz.ts:1",\u001b[39m')).toEqual(['"z.ts:1",'])
  expect(more('+   "x.ts:14",', '+   "y.ts:3",')).toEqual([])
  expect(more('+   "y.ts:3",')).toEqual([])
})
