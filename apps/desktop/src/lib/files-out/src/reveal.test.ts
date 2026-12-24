import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { providePort } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const opened: string[] = []
const shown: string[] = []
const state = { explorer: false, shows: true, gone: false }
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  isDesktop: true,
}))
vi.mock('../../web-backend/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../web-backend/src/api')>()),
  diskPathOf: (path: string) => Promise.resolve(path),
}))
vi.mock('@tauri-apps/plugin-opener', () => ({
  revealItemInDir: (path: string) => {
    opened.push(path)
    return state.gone ? Promise.reject(new Error('gone')) : Promise.resolve()
  },
}))
providePort('explorer.show', {
  offered: () => state.explorer,
  show: (path) => {
    shown.push(path)
    return Promise.resolve(state.shows)
  },
})
const { busy } = await import('../../ui-kit/src/api')
const { reveal } = await import('./reveal')
beforeEach(() => {
  opened.length = 0
  shown.length = 0
  state.explorer = false
  state.shows = true
  state.gone = false
})
const sources = (folder: string, ending: RegExp): string[] =>
  readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    if (statSync(path).isDirectory()) return sources(path, ending)
    return ending.test(name) && !name.includes('.test.') ? [path] : []
  })
const LIB = join(import.meta.dirname, '../..')
const TAURI = join(LIB, '../../src-tauri')
describe('showing a file where it sits', () => {
  test('is the system file manager while the Orden explorer is off', async () => {
    await reveal('/home/me/Downloads/a.pdf')
    expect(shown).toEqual([])
    expect(opened).toEqual(['/home/me/Downloads/a.pdf'])
  })
  test('is the Orden explorer, with the file picked, while it is on', async () => {
    state.explorer = true
    await reveal('/home/me/Downloads/a.pdf')
    expect(shown).toEqual(['/home/me/Downloads/a.pdf'])
    expect(opened).toEqual([])
  })
  test('falls back to the system for what the Orden explorer cannot show', async () => {
    state.explorer = true
    state.shows = false
    await reveal('/root/secret/a.pdf')
    expect(opened).toEqual(['/root/secret/a.pdf'])
  })
  test('is the system when asked for the system by name', async () => {
    state.explorer = true
    await reveal('/home/me/a.pdf', { system: true })
    expect(shown).toEqual([])
    expect(opened).toEqual(['/home/me/a.pdf'])
  })
  test('says so when the file is gone', async () => {
    state.gone = true
    await reveal('/home/me/gone.pdf')
    expect(busy.trouble).toBe('That file could not be read')
    busy.troubles.only()
  })
  test('is asked of the system nowhere else, but for an agent that asks the system by name', () => {
    const own = sources(LIB, /\.(ts|svelte)$/)
      .filter((path) => readFileSync(path, 'utf8').includes('revealItemInDir'))
      .map((path) => relative(LIB, path).replaceAll('\\', '/'))
    expect(own).toEqual(['files-out/src/reveal.ts'])
    const crate = ['src', 'crates']
      .flatMap((under) => sources(join(TAURI, under), /\.rs$/))
      .filter((path) => readFileSync(path, 'utf8').includes('reveal_item_in_dir'))
      .map((path) => relative(TAURI, path).replaceAll('\\', '/'))
    expect(crate).toEqual(['crates/agents/src/system.rs'])
  })
})
