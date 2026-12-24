import { providePort, type SyncStorePort } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  ArchivedSpaces,
  DEEPEST,
  FolderIcons,
  isTile,
  ItemMetaStore,
  sameBookmark,
  SpaceGraphSettings,
} from '../src/api'

const server = vi.hoisted(() => ({
  signIn: null as object | null,
  sent: 0,
  keeps: (icon: string) => !icon.startsWith('data:'),
}))
vi.mock('../../accounts/src/api', () => ({
  account: {
    get signIn() {
      return server.signIn
    },
    spaces: [],
    loadSpaces: () => Promise.resolve(),
  },
  api: {
    saveFolderIcons: (_by: unknown, _id: string, icons: Record<string, string>, tints: Record<string, string>) => {
      server.sent++
      return Promise.resolve({
        icons: Object.fromEntries(Object.entries(icons).filter(([, one]) => server.keeps(one))),
        tints,
      })
    },
  },
}))
const stored = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => void stored.set(key, value),
  removeItem: (key: string) => void stored.delete(key),
  key: (index: number) => [...stored.keys()][index] ?? null,
  get length() {
    return stored.size
  },
  clear: () => stored.clear(),
})
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
})
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
})
describe('what a space keeps beside its files', () => {
  test('a space put away is remembered until it comes back', () => {
    const spaces = new ArchivedSpaces()
    expect(spaces.set('/s', true)).toBe(true)
    expect(spaces.set('/s', true)).toBe(false)
    expect(spaces.has('/s')).toBe(true)
    spaces.set('/s', false)
    expect(spaces.has('/s')).toBe(false)
  })
  test('a bookmark is the same by kind, place and words, and a tile is a note', () => {
    const plan = { kind: 'note', path: 'Plan.md', text: 'Plan' } as const
    expect(sameBookmark(plan, { ...plan })).toBe(true)
    expect(sameBookmark(plan, { ...plan, kind: 'folder' })).toBe(false)
    expect(isTile(plan)).toBe(true)
    expect(isTile({ ...plan, kind: 'folder' })).toBe(false)
  })
})
describe('a folder icon', () => {
  test('may be a small picture kept whole, and a longer one is not kept', () => {
    const picture = (length: number) => `data:image/png;base64,${'A'.repeat(length - 22)}`
    const icons = new FolderIcons(() => '/s')
    icons.set('/s/Work', picture(2048))
    icons.set('/s/Notes', picture(2049))
    expect(icons.iconOf('/s/Work')).toBe(picture(2048))
    expect(icons.iconOf('/s/Notes')).toBeNull()
    const again = new FolderIcons(() => '/s')
    expect(again.iconOf('/s/Work')).toBe(picture(2048))
    expect(again.iconOf('/s/Notes')).toBeNull()
  })
})
describe("a space's graph settings", () => {
  test('with no space open there is nothing to change', () => {
    const settings = new SpaceGraphSettings(() => null)
    const before = settings.here
    settings.set({ depth: DEEPEST })
    expect(settings.here).toEqual(before)
  })
})
describe('what another window keeps', () => {
  test('a space put away there is told here, and one put away here before hearing of it keeps both', () => {
    vi.stubGlobal('window', new EventTarget())
    const heard = vi.fn()
    const [here, there] = [new ArchivedSpaces(heard), new ArchivedSpaces()]
    there.set('/theirs', true)
    here.set('/mine', true)
    expect(new ArchivedSpaces().roots).toEqual(['/theirs', '/mine'])
    expect(heard).toHaveBeenCalledTimes(1)
    there.set('/theirs', false)
    window.dispatchEvent(Object.assign(new Event('storage'), { key: 'orden:archived-spaces' }))
    expect(here.has('/theirs')).toBe(false)
    expect(heard).toHaveBeenCalledTimes(2)
    vi.stubGlobal('window', undefined)
  })
  test('what a deleted file looked like there comes back here, also after one was deleted here', () => {
    const [here, there] = [new ItemMetaStore(() => '/s'), new ItemMetaStore(() => '/s')]
    there.set('/s/Theirs.md', { icon: 'star' })
    there.gone('/s/Theirs.md', '/s', 'theirs')
    here.set('/s/Mine.md', { icon: 'rocket' })
    here.gone('/s/Mine.md', '/s', 'mine')
    there.cameBack('/s/Mine.md', '/s', 'mine')
    here.cameBack('/s/Theirs.md', '/s', 'theirs')
    expect(new ItemMetaStore(() => '/s').itemsOf('/s')).toMatchObject({
      'Mine.md': { icon: 'rocket' },
      'Theirs.md': { icon: 'star' },
    })
  })
})
describe('a push to the account', () => {
  const picture = 'data:image/png;base64,AAAA'
  async function pushed(icons: FolderIcons, path: string, icon: string) {
    const before = server.sent
    icons.set(path, icon)
    await vi.waitFor(() => expect(server.sent).toBe(before + 1))
    await vi.advanceTimersByTimeAsync(1)
  }
  beforeEach(() => {
    server.signIn = {}
    server.keeps = (icon) => !icon.startsWith('data:')
  })
  afterEach(() => {
    server.signIn = null
  })
  test('lands only when the answer keeps what was sent, so what the account dropped is offered again', async () => {
    const gone = providePort('sync.store', { remoteIdFor: () => 'remote' } as unknown as SyncStorePort)
    const icons = new FolderIcons(() => '/s')
    icons.adopt('/s', {}, {}, 'me')
    await pushed(icons, '/s/Work', picture)
    const offered = server.sent
    icons.adopt('/s', {}, {}, 'me')
    expect(icons.iconOf('/s/Work')).toBe(picture)
    await vi.waitFor(() => expect(server.sent).toBe(offered + 1))
    await vi.advanceTimersByTimeAsync(1)
    const before = server.sent
    icons.adopt('/s', {}, {}, 'me')
    icons.adopt('/s', {}, {}, 'me')
    await vi.waitFor(() => expect(server.sent).toBe(before + 1))
    await vi.advanceTimersByTimeAsync(1)
    expect(server.sent).toBe(before + 1)
    server.keeps = () => true
    await pushed(icons, '/s/Plan', 'rocket')
    icons.adopt('/s', { Plan: 'rocket' }, {}, 'me')
    expect(icons.iconOf('/s/Work')).toBeNull()
    gone()
  })
})
