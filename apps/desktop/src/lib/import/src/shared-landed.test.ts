import type { Shared, SharedItem } from '@orden/contracts'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({ stored: [] as string[], full: false, files: new Map<string, string>() }))
vi.mock('../../workspace/src/api', async (original) => {
  const real = await original<typeof import('../../workspace/src/api')>()
  vi.spyOn(real.workspace, 'fileCame').mockResolvedValue(undefined)
  vi.spyOn(real.workspace, 'loadTree').mockResolvedValue(undefined)
  vi.spyOn(real.workspace, 'pageNoteForPdf').mockResolvedValue(null)
  return {
    ...real,
    storeBeside: (_bytes: ArrayBuffer, note: string, name: string) => {
      world.stored.push(`${note} ${name}`)
      return Promise.resolve(world.full ? null : `https://orden.so/i/${name}`)
    },
  }
})
vi.mock('../../sharing/src/api', async (original) => ({
  ...(await original<typeof import('../../sharing/src/api')>()),
  canWriteAt: () => true,
}))
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  invoke: () => Promise.resolve(null),
  onDisk: () => Promise.resolve(false),
}))
vi.mock('../../file-writes/src/api', async (original) => ({
  ...(await original<typeof import('../../file-writes/src/api')>()),
  writeNewNote: (path: string, text: string) => {
    world.files.set(path, text)
    return Promise.resolve(path)
  },
  writeFresh: (path: string) => {
    world.files.set(path, '')
    return Promise.resolve(path)
  },
}))
const { landShared } = await import('./api')
const share = (...items: SharedItem[]): Shared => ({
  action: '',
  subject: '',
  items,
  title: 'Trip',
  words: '',
  markdown: '',
  task: '',
  fitsInNote: true,
})
const item = (name: string, mime: string): SharedItem => ({ name, mime, size: 1, text: null })
const held = new Map([0, 1, 2].map((at) => [at, new Uint8Array([at + 1])]))
beforeEach(() => {
  world.stored = []
  world.files.clear()
  world.full = false
})
describe('a share landed in a space', () => {
  test('hands every picture and file to the one way they are stored, and writes only notes itself', async () => {
    const shared = share(
      item('tent.png', 'image/png'),
      item('route.pdf', 'application/pdf'),
      item('a.md', 'text/plain'),
    )
    expect(await landShared(shared, held, '/s', 'Trips')).toContain('Trips/Trip.md')
    expect(world.stored).toEqual(['/s/Trips/shared.md tent.png', '/s/Trips/shared.md route.pdf'])
    expect([...world.files.keys()]).toEqual(['/s/Trips/Trip.md', '/s/Trips/a.md'])
    expect(world.files.get('/s/Trips/Trip.md')).toContain('![](https://orden.so/i/tent.png)')
  })
  test('a picture that could not be stored lands no note that would lack it', async () => {
    world.full = true
    await expect(landShared(share(item('tent.png', 'image/png')), held, '/s')).rejects.toThrow('tent.png')
    expect(world.stored).toEqual(['/s/shared.md tent.png'])
    expect([...world.files]).toEqual([])
  })
  test('a PDF on its own is its notebook, not a file beside one', async () => {
    expect(await landShared(share(item('Lecture.pdf', 'application/pdf')), held, '/s')).toContain('Trip.pdf')
    expect(world.stored).toEqual([])
  })
})
