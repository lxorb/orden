import { providePort } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  chosen: null as string | null,
  held: null as Promise<string | null> | null,
  asked: [] as string[],
  written: [] as { path: string; bytes: number[] }[],
  failing: false,
  handing: false,
  kept: new Map<string, string>(),
}))
vi.mock('@tauri-apps/plugin-dialog', () => ({
  save: (options: { defaultPath?: string }) => {
    world.asked.push(options.defaultPath ?? '')
    return world.held ?? Promise.resolve(world.chosen)
  },
}))
vi.mock('../../platform/src/api', () => ({
  isNative: true,
  isMobile: false,
  isDesktop: true,
  handsOut: () => world.handing,
  storedText: (key: string) => world.kept.get(key) ?? null,
  keep: (key: string, value: string) => (world.kept.set(key, value), true),
}))
const { said } = await import('../../ui-kit/src/api')
const { giveOut } = await import('../src/api')
const write = (path: string, bytes: Uint8Array): Promise<void> => {
  if (world.failing) return Promise.reject(new Error('the disk is full'))
  world.written.push({ path, bytes: [...bytes] })
  return Promise.resolve()
}
async function told(): Promise<string[]> {
  await vi.dynamicImportSettled()
  return saying.mock.calls.map(([words]) => words)
}
let saying = vi.spyOn(said, 'say')
beforeEach(() => {
  Object.assign(world, {
    chosen: '/home/me/Exports/Time.csv',
    held: null,
    asked: [],
    written: [],
    failing: false,
    handing: false,
  })
  world.kept.clear()
  saying = vi.spyOn(said, 'say')
})
afterEach(() => vi.restoreAllMocks())
describe('a file handed out on the desktop by an app that gave no writer (lxorb/orden-issues#2205)', () => {
  test('asks no place, writes nothing and says it did not work', async () => {
    expect(await giveOut('Time.csv', new Blob(['a']))).toBeNull()
    expect([world.asked, world.written, await told()]).toEqual([[], [], ['That did not work']])
  })
})
describe('a file handed out on the desktop (lxorb/orden-issues#2205)', () => {
  let gone: () => void = () => undefined
  beforeEach(() => (gone = providePort('files.bytes', { write })))
  afterEach(() => gone())
  test('is written by the app writer where the person chose, named as it landed, and asked next time in that folder', async () => {
    world.chosen = '/home/me/Exports/Hours.csv'
    expect(await giveOut('Time.csv', new Blob(['a,b']))).toBe('Hours.csv')
    expect(world.written).toEqual([{ path: '/home/me/Exports/Hours.csv', bytes: [...new TextEncoder().encode('a,b')] }])
    await giveOut('Other.csv', new Blob(['c']))
    expect(world.asked).toEqual(['Time.csv', '/home/me/Exports/Other.csv'])
  })
  test('offers one clean name, whatever folders or marks the name it was handed holds', async () => {
    world.chosen = null
    const long = `${'x'.repeat(300)}.pdf`
    const wide = `${'漢'.repeat(200)}.pdf`
    const faces = `${'😀'.repeat(200)}.txt`
    const names = [
      '../x',
      '/etc/passwd',
      'C:\\Windows\\win.ini',
      'a/b',
      'CON',
      'con.txt',
      '',
      '..',
      ' .hidden. ',
      long,
      wide,
      faces,
      'bell\u0007.txt',
      'evil\u202Etxt.exe',
      'a\u200Bb\u2066c.txt',
      `aux${' '.repeat(260)}z`,
      `CON${' '.repeat(300)}x.txt`,
      'ملف\u200Cنص.txt',
      'a\u00ADb\uFEFF\u{E0041}.txt',
    ]
    for (const name of names) await giveOut(name, new Blob(['a']))
    expect(world.asked).toEqual([
      'x',
      'passwd',
      'win.ini',
      'b',
      'ＣON',
      'ｃon.txt',
      'File',
      'File',
      'hidden',
      `${'x'.repeat(251)}.pdf`,
      `${'漢'.repeat(83)}.pdf`,
      `${'😀'.repeat(62)}.txt`,
      'bell.txt',
      'eviltxt.exe',
      'abc.txt',
      'ａux',
      'ＣON.txt',
      'ملف\u200Cنص.txt',
      'ab.txt',
    ])
  })
  test('is neither fetched, written nor said to download, which begins every flight, when the person cancels', async () => {
    world.chosen = null
    let fetched = 0
    expect(await giveOut('Time.csv', () => Promise.resolve((fetched++, new Blob(['a']))))).toBeNull()
    expect([fetched, world.written, await told()]).toEqual([0, [], []])
  })
  test('whose bytes do not come is not written, and says it did not work without saying it downloads', async () => {
    expect(await giveOut('Time.csv', () => Promise.reject(new Error('403')))).toBeNull()
    expect([world.written, await told()]).toEqual([[], ['That did not work']])
  })
  test('whose write fails says it began, then that it did not work', async () => {
    world.failing = true
    expect(await giveOut('Time.csv', new Blob(['a,b']))).toBeNull()
    expect(await told()).toEqual(['Downloading Time.csv', 'That did not work'])
  })
  test('is saved once at a time: asked again while its first save is open, it asks nothing more', async () => {
    let answer: (path: string | null) => void = () => undefined
    world.held = new Promise((done) => (answer = done))
    const first = giveOut('Notes.txt', new Blob(['a']), {}, 'chat/hash')
    await vi.waitFor(() => expect(world.asked).toHaveLength(1))
    expect(await giveOut('Notes.txt', new Blob(['a']), {}, 'chat/hash')).toBeNull()
    answer('/home/me/Notes.txt')
    expect(await first).toBe('Notes.txt')
    world.held = null
    world.chosen = null
    await giveOut('Notes.txt', new Blob(['a']), {}, 'chat/hash')
    expect(world.asked).toHaveLength(2)
  })
  test('on a phone or the web asks no place and is said going', async () => {
    world.handing = true
    expect(await giveOut('Notes.txt', new Blob(['a']))).toBe('Notes.txt')
    expect([world.asked, world.written, await told()]).toEqual([[], [], ['Downloading Notes.txt']])
    expect(await giveOut('Gone.txt', () => Promise.reject(new Error('offline')))).toBeNull()
    expect((await told()).slice(1)).toEqual(['That did not work'])
    const bytes = vi.fn(() => Promise.resolve(new Blob(['a'])))
    const twice = [giveOut('Twice.txt', bytes), giveOut('Twice.txt', bytes)]
    expect([await Promise.all(twice), bytes.mock.calls.length]).toEqual([['Twice.txt', null], 1])
  })
})
