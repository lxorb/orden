import { beforeEach, describe, expect, test, vi } from 'vitest'
import { toBase64 } from '../../platform/src/bytes'
import type { Planned } from './plan'
import type { Arriving } from './run.svelte'
import { mozLz4Of, SIDEBAR } from './zen.fixture'
import { ZEN_1_17, ZEN_1_17_PLACES } from './zen-versions.fixture'

const written: { root: string; files: Planned[] }[] = []
const spaces: { id: string; name: string; root: string }[] = []
const done: string[] = []
const marks: { kind: string; path: string; text: string }[] = []
let refused = ''
let firefoxSession: unknown = null
let places: unknown = null
vi.mock('../../platform/src/tauri', () => ({
  isNative: false,
  platform: () => 'linux',
  invoke: (command: string, args: Record<string, unknown>) => {
    const packed = (said: unknown) =>
      Promise.resolve(toBase64(mozLz4Of(new TextEncoder().encode(JSON.stringify(said)))))
    if (command === 'read_browser_file') {
      if (args.file === 'zen-sessions.jsonlz4') return packed(SIDEBAR)
      if (args.file === 'sessionstore.jsonlz4' && firefoxSession) return packed(firefoxSession)
      return Promise.reject(new Error('no such file'))
    }
    if (command === 'read_browser_places') {
      return places ? Promise.resolve(JSON.stringify(places)) : Promise.reject(new Error('locked'))
    }
    return Promise.reject(new Error(`no ${command} here`))
  },
  isDesktop: true,
}))
vi.mock('./apply', () => ({
  UNWRITABLE: 'unwritable',
  importSpace: async (placed: (named: (path: string) => string) => Planned[], wanted: string) => {
    const { workspace } = await import('../../workspace/src/api')
    const space = await workspace.addSpace(wanted)
    if (!space) throw new Error('unwritable')
    const named = (path: string) => path
    const files = placed(named)
    written.push({ root: space.root, files })
    return { space, landed: files, named }
  },
}))
vi.mock('../../workspace/src/api', () => {
  let active: string | null = null
  return {
    workspace: {
      spaces,
      addSpace: (asked: string) => {
        if (asked === refused) return Promise.resolve(undefined)
        const name = spaces.some((one) => one.name === asked) ? `${asked} 2` : asked
        const space = { id: name, name, root: `/spaces/${name}` }
        spaces.push(space)
        active = space.id
        return Promise.resolve(space)
      },
      arranged: {
        set: (folder: string, names: string[]) => void done.push(`order ${folder}: ${names.join(', ')}`),
      },
      sorting: { settle: () => void done.push(`sort ${String(active)} manual`) },
      setIcon: (id: string, icon: string, tint: string | null) => void done.push(`icon ${id} ${icon} ${String(tint)}`),
      setFolderIcon: (path: string, icon: string) => void done.push(`folder icon ${path} ${icon}`),
      bookmarks: {
        toggleAll: (added: typeof marks) => void marks.push(...added),
      },
    },
  }
})
const { landZen } = await import('./zen-landing')
const arriving = (): Arriving => ({ landed: [], failed: [], lost: [] })
let told = arriving()
const PROFILE = {
  name: 'Default (release)',
  path: '/zen/profile',
  files: ['zen-sessions-backup/clean.jsonlz4', 'zen-sessions.jsonlz4'],
}
beforeEach(() => {
  told = arriving()
  refused = ''
  firefoxSession = null
  places = null
  written.length = 0
  spaces.length = 0
  done.length = 0
  marks.length = 0
})
describe('Zen brought into Orden', () => {
  test('makes a space of every Zen space, in its order, with its icon and Essentials', async () => {
    const first = await landZen(PROFILE, told)
    expect(first.name).toBe('Home')
    expect(spaces.map((one) => one.name)).toEqual(['Home', 'Work', 'Reading'])
    expect(written.map((one) => [one.root, one.files.length])).toEqual([
      ['/spaces/Home', 2],
      ['/spaces/Work', 7],
      ['/spaces/Reading', 0],
    ])
    expect(done).toContain('order /spaces/Work: Docs, Board.url, b - Search.url, Later.md')
    expect(done).toContain('order /spaces/Work/Docs: The guide.url, API, Left.url, Right.url')
    expect(done).toContain('sort Work manual')
    expect(done).toContain('icon Home 🏡 null')
    expect(done).toContain('icon Work briefcase blue')
    expect(done).toContain('folder icon /spaces/Work/Docs book')
    expect(told.lost).toContain('Containers stay in Zen')
    expect(marks).toEqual([{ kind: 'note', path: 'Mail.url', text: '' }])
  })
  test('comes into new spaces the second time, and touches none that is there', async () => {
    await landZen(PROFILE, told)
    written.length = 0
    await landZen(PROFILE, told)
    expect(written.map((one) => one.root)).toEqual(['/spaces/Home 2', '/spaces/Work 2', '/spaces/Reading 2'])
  })
  test('names a space that could not be made, while the rest still land', async () => {
    refused = 'Work'
    const first = await landZen(PROFILE, told)
    expect(first.name).toBe('Home')
    expect(written.map((one) => one.root)).toEqual(['/spaces/Home', '/spaces/Reading'])
    expect(told.failed).toContainEqual({ path: 'Work', why: 'unwritable' })
  })
  test("says so when none of the profile's files can be read", async () => {
    await expect(landZen({ ...PROFILE, files: ['sessionstore.jsonlz4'] }, told)).rejects.toThrow(
      'Zen’s tabs could not be read.',
    )
    expect(spaces).toEqual([])
  })
})
test('a Zen up to 1.17 brought into Orden takes its spaces and its Essentials out of Places, which its session lacks', async () => {
  firefoxSession = ZEN_1_17
  places = ZEN_1_17_PLACES
  const first = await landZen({ ...PROFILE, files: ['sessionstore.jsonlz4', 'places.sqlite'] }, told)
  expect(first.name).toBe('Home')
  expect(spaces.map((one) => one.name)).toEqual(['Home', 'Work'])
  expect(marks.map((one) => one.path)).toEqual(['Mail.url', 'Calendar.url', 'Chat.url'])
})
