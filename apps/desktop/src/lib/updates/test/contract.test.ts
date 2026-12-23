import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { asChannel, install } from '../src/api'
import { newsByHand, newsOf } from '../src/news'

const asked = vi.hoisted(() => vi.fn(() => Promise.resolve(true)))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  invoke: asked,
}))

const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
describe('the module stands on its own', () => {
  test('the api leaves the update by the system and the move to Applications behind doors', () => {
    const api = readFileSync(join(SRC, 'api.ts'), 'utf8')
    const statics = [...api.matchAll(/from '\.\/([A-Za-z.-]+)'/g)].map((found) => found[1])
    expect(statics).not.toContain('system-update')
    expect(statics).not.toContain('app-place')
  })
})
describe('an update', () => {
  test('comes from the stable channel unless the unstable one was asked for', () => {
    expect(asChannel('unstable')).toBe('unstable')
    expect(asChannel('nightly')).toBe('stable')
    expect(asChannel(undefined)).toBe('stable')
  })
})
describe('a window that closes', () => {
  test('asks for the install in one call, so none has to give anything back', async () => {
    expect(await install('stable', true)).toBe(true)
    expect(asked.mock.calls).toEqual([['update_install', { channel: 'stable', closing: true }]])
  })
})
describe('after an update', () => {
  test('the reader is told what came since the version last run, from what shipped with the build', () => {
    const shipped = [
      { version: '2.0.0', bugs: 3, added: ['Tabs'] },
      { version: '2.1.0', bugs: 4, added: ['Search'] },
    ]
    expect(newsOf(shipped, '1.9.0', '2.1.0')).toEqual({
      version: '2.1.0',
      since: '1.9.0',
      bugs: 7,
      added: ['Search', 'Tabs'],
      updates: 2,
    })
  })
})
describe('the news opened by hand', () => {
  test('shows the latest releases the build carries, even with nothing new since the last start', () => {
    const shipped = [
      { version: '2.0.0', bugs: 3, added: ['Tabs'] },
      { version: '2.1.0', bugs: 4, added: ['Search'] },
    ]
    expect(newsByHand('2.1.0', shipped)).toMatchObject({ version: '2.1.0', bugs: 4, added: ['Search'], byHand: true })
  })
})
