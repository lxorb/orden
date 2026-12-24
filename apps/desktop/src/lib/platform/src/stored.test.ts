import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import {
  forget,
  isBoolean,
  isNumber,
  isRecord,
  isString,
  keep,
  parsed,
  recordOf,
  stored,
  storedText,
  stringList,
} from './stored'

afterEach(() => vi.unstubAllGlobals())
test('what is not JSON reads as nothing', () => {
  expect([parsed('{"a":1}'), parsed(null), parsed('{"a":'), parsed('')]).toEqual([{ a: 1 }, null, null, null])
})
test('a write says whether storage took it, and what is not there reads as nothing', () => {
  const store = new Map([['list', '[1,2]']])
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (value.length > 8) throw new Error('quota exceeded')
      store.set(key, value)
    },
  })
  expect([keep('k', 'small'), keep('k', 'a value too long for this storage')]).toEqual([true, false])
  expect([storedText('k'), stored('list'), storedText('missing'), stored('missing')]).toEqual([
    'small',
    [1, 2],
    null,
    null,
  ])
})
test('a browser that refuses storage outright keeps nothing and throws nothing', () => {
  const refuses = () => {
    throw new Error('site data is blocked')
  }
  vi.stubGlobal('localStorage', { getItem: refuses, setItem: refuses, removeItem: refuses })
  expect([storedText('k'), stored('k'), keep('k', 'v')]).toEqual([null, null, false])
  expect(() => forget('k')).not.toThrow()
})
test('this file alone reads and writes storage', () => {
  const root = join(import.meta.dirname, '../../..')
  const touching = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.(ts|svelte)$/.test(name) && !name.endsWith('.test.ts'))
    .filter((name) => /localStorage\.(getItem|setItem|removeItem|clear)\(/.test(readFileSync(join(root, name), 'utf8')))
  expect(touching.map((name) => name.replace(/\\/g, '/'))).toEqual(['lib/platform/src/stored.ts'])
})
test('a check takes only what it names, and a record drops the entries that do not fit', () => {
  expect([{}, null, [], 'x'].map(isRecord)).toEqual([true, false, false, false])
  expect([3, Number.NaN, Number.POSITIVE_INFINITY, '3'].map(isNumber)).toEqual([true, false, false, false])
  expect([['a'], [], ['a', 2], { 0: 'a' }, null].map(stringList)).toEqual([['a'], [], null, null, null])
  expect(recordOf({ a: 'one', b: 2, c: 'three' }, isString)).toEqual({ a: 'one', c: 'three' })
  expect([recordOf({ a: true, b: 'no' }, isBoolean), recordOf(['a'], isString)]).toEqual([{ a: true }, {}])
})
