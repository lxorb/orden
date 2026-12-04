import { describe, expect, test } from 'vitest'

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

describe('a guard that fails', () => {
  test('is named by its file, its project and its test, and only where it failed', () => {
    const module = one('failed', { tests: { 'a > b': failed('no'), 'a > c': { state: 'passed' } } })
    expect(failuresOf([module], [])).toEqual([
      { file: 'test/a.test.ts', at: 'test/a.test.ts [node] > a > b', why: 'no' },
    ])
  })

  test('is named where no test of it could run', () => {
    const at = (module: unknown) => failuresOf([module], []).map((held) => held.at)
    expect(at(one('failed', { errors: ['Cannot find module'] }))).toEqual(['test/a.test.ts [node] > (the file itself)'])
    expect(at(one('failed', { suites: [suite('a', 'beforeAll'), suite('b')] }))).toEqual([
      'test/a.test.ts [node] > a (around its tests)',
    ])
    expect(at(one('pending'))).toEqual(['test/a.test.ts [node] > (the file did not finish)'])
    expect(at(one('passed'))).toEqual([])
  })

  test('is named where it failed outside every test', () => {
    expect(failuresOf([], [{ message: 'Worker exited' }])).toEqual([
      { file: '', at: '(outside any test) Worker exited', why: 'Worker exited' },
    ])
  })
})

describe('a failing guard and the base', () => {
  test('is new beside an old one in the same file', () => {
    const told = compare([failure('a > old'), failure('a > new')], [failure('a > old')])
    expect(told.fresh).toEqual([failure('a > new')])
    expect(told.old).toEqual([failure('a > old')])
  })

  test('is new where the base failed only as a whole file, and the other way round', () => {
    expect(compare([failure('a > b')], [failure('a > (the file itself)')]).fresh).toHaveLength(1)
    expect(compare([failure('a > (the file itself)')], [failure('a > b')]).fresh).toHaveLength(1)
  })

  test('is new where one name fails more often than on the base', () => {
    const told = compare([failure('a > b'), failure('a > b')], [failure('a > b')])
    expect([told.fresh.length, told.old.length]).toEqual([1, 1])
  })

  test('is new where the base failed nothing', () => {
    expect(compare([failure('a > b')], []).fresh).toHaveLength(1)
  })

  test('is told where it finds more than on the base, whatever the line numbers, and not where it finds less', () => {
    const found = (...lines: string[]) =>
      ['\u001b[32m- Expected\u001b[39m', '\u001b[31m+ Received\u001b[39m', '- []', '+ [', ...lines, '+ ]'].join('\n')
    const base = [failure('a > b', found('+   "x.ts:12",', '+   "y.ts:3",'))]
    const told = (...lines: string[]) => compare([failure('a > b', found(...lines))], base)
    expect(told('+   "x.ts:14",', '+   "\u001b[31mz.ts:1",\u001b[39m').more.map((held) => held.lines)).toEqual([
      ['"z.ts:1",'],
    ])
    for (const less of [told('+   "x.ts:14",', '+   "y.ts:3",'), told('+   "y.ts:3",')]) {
      expect([less.fresh.length, less.more.length, less.old.length]).toEqual([0, 0, 1])
    }
  })
})
