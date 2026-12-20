import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { providePort, type Shared } from '@orden/contracts'
import { afterEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  phone: false,
  shared: '',
  heard: new Map<string, unknown>(),
  opened: [] as string[],
  asked: [] as string[][],
  said: [] as string[],
  done: [] as string[],
}))
vi.mock('../../platform/src/api', () => ({
  onTheActivity: () => world.phone,
  answer: (name: string, heard: unknown) => void world.heard.set(name, heard),
  frameWord: () => Promise.resolve('word'),
  wordSaid: () => new Promise(() => undefined),
  method: (name: string) =>
    ({
      handed: () => '',
      shared: () => world.shared,
      sharedBytes: () => '',
      sharedDone: (word: string) => void world.done.push(word),
    })[name],
  log: () => undefined,
  joinPath: (root: string, name: string) => `${root}/${name}`,
  afterQuiet: () => Object.assign(() => undefined, { cancel: () => undefined, flush: () => undefined }),
}))
vi.mock('../../sharing/src/api', () => ({ canWriteAt: () => true }))
vi.mock('../../tasks-model/src/api', () => ({ todos: { todos: [] } }))
vi.mock('../src/share-notes', () => ({
  askNotes: async (
    shared: { title: string },
    _bytes: unknown,
    land: (chosen: { root: string; into: string; title: string }) => Promise<string | null>,
  ) => {
    world.asked.push([shared.title])
    return { path: await land({ root: '/mine', into: 'Trips', title: 'Typed over' }), where: 'Trips' }
  },
  sayNotes: (words: string, onopen: () => void) => {
    world.said.push(words)
    onopen()
    return Promise.resolve()
  },
}))
vi.mock('../../modes/src/api', () => ({
  assetFolder: () => 'assets',
}))
vi.mock('../../panes/src/api', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  views: { of: () => null },
}))
vi.mock('../../commands/src/api', () => ({ appCommands: () => [] }))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    shownSpaces: [{ id: 'mine', name: 'Mine', root: '/mine' }],
    activeSpace: { id: 'mine', name: 'Mine', root: '/mine' },
    active: null,
    panes: { focusedId: 'a' },
    open: (path: string) => {
      world.opened.push(path)
      return Promise.resolve()
    },
    openEntry: () => Promise.resolve(),
  },
}))
const { startHanded } = await import('../src/api')
const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
const ROOT = join(HERE, '../../../../..')
const ENDINGS = ['', '.ts', '.svelte.ts', '.svelte', '/index.ts']
function sources(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.(ts|svelte)$/.test(name) && !name.includes('.test.') ? [path] : []
  })
}
function reached(): string[] {
  return sources(SRC).flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(/(?:from |import\()'(\.[^']*)'/g)].flatMap((found) => {
      const target = resolve(dirname(file), found[1] ?? '')
      if (target.startsWith(SRC)) return []
      const path = ENDINGS.map((one) => target + one).find((one) => existsSync(one))
      return [relative(ROOT, path ?? target)]
    }),
  )
}
const SHARE = JSON.stringify({ items: [{ name: '', mime: 'text/plain', text: 'a link' }] })
afterEach(() => {
  world.phone = false
  world.shared = ''
  world.heard.clear()
  world.opened = []
  world.asked = []
  world.said = []
  world.done = []
})
describe('the module stands on its own', () => {
  test('reaches the import only through its port', () => {
    expect(reached().filter((path) => path.includes('/import/'))).toEqual([])
  })
})
describe('the handover', () => {
  test('off the phone, listens for nothing', () => {
    world.shared = SHARE
    const stop = startHanded()
    expect(world.heard.size).toBe(0)
    stop()
    expect(world.done).toEqual([])
  })
  test('a share of words lands through the import port where the sheet says, and the toast opens it', async () => {
    const landed: { root: string; folder: string; into: string | undefined; title: string }[] = []
    const unbind = providePort('import.bring', {
      here: () => Promise.resolve(new Set()),
      browser: () => Promise.resolve([]),
      notes: () => Promise.resolve({ picked: false, trouble: null }),
      shared: (json) =>
        Promise.resolve(
          json === SHARE
            ? ({
                action: '',
                subject: '',
                items: [{ name: '', mime: 'text/plain', size: 0, text: 'a link' }],
                title: 'A link',
                words: 'a link',
                markdown: 'a link',
                task: 'a link',
                fitsInNote: true,
              } satisfies Shared)
            : null,
        ),
      landShared: (shared, _bytes, root, folder, into) => {
        landed.push({ root, folder, into, title: shared.title })
        return Promise.resolve('/mine/Trips/Typed over.md')
      },
    })
    world.phone = true
    world.shared = SHARE
    const stop = startHanded()
    expect(world.heard.has('__ordenHanded')).toBe(true)
    await vi.waitFor(() => expect(world.done).toEqual(['word']))
    expect(world.asked).toEqual([['A link']])
    expect(landed).toEqual([{ root: '/mine', folder: 'assets', into: 'Trips', title: 'Typed over' }])
    expect(world.said).toEqual(['Saved to Trips'])
    expect(world.opened).toEqual(['/mine/Trips/Typed over.md'])
    stop()
    unbind()
  })
})
