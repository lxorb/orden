import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'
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

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
test('what is not JSON reads as nothing', () => {
  expect([parsed('{"a":1}'), parsed(null), parsed('{"a":'), parsed('')]).toEqual([{ a: 1 }, null, null, null])
})
test('a write says whether storage took it, and what is not there reads as nothing', () => {
  vi.stubGlobal('localStorage', memoryStorage(new Map([['list', '[1,2]']]), 8))
  expect([keep('orden:tree', 'small'), keep('orden:tree', 'a value too long for this storage')]).toEqual([true, false])
  expect([storedText('orden:tree'), stored('list'), storedText('missing'), stored('missing')]).toEqual([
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
  for (const one of ['getItem', 'setItem', 'removeItem'] as const)
    vi.spyOn(localStorage, one).mockImplementation(refuses)
  expect([storedText('orden:tree'), stored('orden:tree'), keep('orden:tree', 'v')]).toEqual([null, null, false])
  expect(() => forget('orden:tree')).not.toThrow()
})
test('only what is handed over whole or named again is written under a key not listed', () => {
  const root = join(import.meta.dirname, '../../..')
  const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.(ts|svelte)$/.test(name) && !/\.test\.ts$|[\\/]test[\\/]/.test(name))
    .map((name) => ({ name: name.replace(/\\/g, '/'), text: readFileSync(join(root, name), 'utf8') }))
  const having = (what: RegExp) => files.filter(({ text }) => what.test(text)).map(({ name }) => name)
  expect(having(/\bas (StoredKey|KeyFor|KeyWith)\b/)).toEqual([
    'lib/handoff/src/handoff.ts',
    'lib/workspace/src/moved.ts',
  ])
})
test('a check takes only what it names, and a record drops the entries that do not fit', () => {
  expect([{}, null, [], 'x'].map(isRecord)).toEqual([true, false, false, false])
  expect([3, Number.NaN, Number.POSITIVE_INFINITY, '3'].map(isNumber)).toEqual([true, false, false, false])
  expect([['a'], [], ['a', 2], { 0: 'a' }, null].map(stringList)).toEqual([['a'], [], null, null, null])
  expect(recordOf({ a: 'one', b: 2, c: 'three' }, isString)).toEqual({ a: 'one', c: 'three' })
  expect([recordOf({ a: true, b: 'no' }, isBoolean), recordOf(['a'], isString)]).toEqual([{ a: true }, {}])
})
test('what the disk refused is told once, and what it took is not', async () => {
  vi.resetModules()
  const { providePort } = await import('@orden/contracts')
  const { keep, tellRefused } = await import('./stored')
  const { recorded } = await import('../../storage/src/api')
  const said: string[] = []
  providePort('shell.notice', { say: (words: string) => said.push(words) })
  tellRefused()
  keep('orden:tree', 'one')
  await recorded()
  expect(said).toEqual([])
  vi.spyOn(indexedDB, 'open').mockImplementation(() => {
    throw new Error('the disk is full')
  })
  for (const value of ['two', 'three']) {
    keep('orden:tree', value)
    await expect(recorded()).rejects.toThrow('the disk is full')
  }
  expect(said).toHaveLength(1)
})
