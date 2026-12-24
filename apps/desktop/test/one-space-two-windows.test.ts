import { beforeEach, expect, test, vi } from 'vitest'
import { settleUp } from '../src/lib/parting/src/api'
import {
  Archive,
  Bookmarks,
  Excluded,
  FolderIcons,
  ItemMetaStore,
  SpaceGraphSettings,
} from '../src/lib/space-kept/src/api'
import { Arranged } from '../src/lib/tree/src/api'
import { memoryStorage } from './disk'

const ROOT = '/s'
const at = (name: string) => `${ROOT}/${name}`
interface Opened {
  store: {
    moved: (from: string, to: string, root: string, into?: string) => void
    gone: (path: string, root: string, back?: string) => void
    cameBack: (path: string, root: string, back: string) => void
    forget: (root: string, back?: string) => void
    spaceMoved: (from: string, to: string) => void
  }
  add: (name: string) => unknown
  names: (root: string) => string[]
  meets: () => unknown
}
const stores: Record<string, () => Opened> = {
  archive: () => {
    const store = new Archive(() => ROOT)
    return {
      store,
      add: (name) => store.change(ROOT, [name], []),
      names: (root) => [...store.keysOf(root)],
      meets: () => store.adopt(ROOT, { archived: {} }, 'me'),
    }
  },
  bookmarks: () => {
    const store = new Bookmarks(() => ROOT)
    return {
      store,
      add: (path) => store.toggle({ kind: 'note', path, text: '' }),
      names: (root) => store.of(root).map((one) => one.path),
      meets: () => store.adopt(ROOT, { bookmarks: [] }, 'me'),
    }
  },
  excluded: () => {
    const store = new Excluded(() => ROOT)
    return {
      store,
      add: (name) => store.toggle(at(name)),
      names: (root) => store.of(root),
      meets: () => store.adopt(ROOT, { excluded: [] }, 'me'),
    }
  },
  'folder icons': () => {
    const store = new FolderIcons(() => ROOT)
    return {
      store,
      add: (name) => store.set(at(name), 'star'),
      names: (root) => Object.keys(store.of(root)),
      meets: () => store.adopt(ROOT, { icons: {}, tints: {} }, 'me'),
    }
  },
  'item meta': () => {
    const store = new ItemMetaStore(() => ROOT)
    return {
      store,
      add: (name) => store.set(at(name), { icon: 'star' }),
      names: (root) => Object.keys(store.itemsOf(root)),
      meets: () => store.markMoved(ROOT),
    }
  },
  graph: () => {
    const store = new SpaceGraphSettings(() => ROOT)
    return {
      store,
      add: (name) => store.set(name === 'one' ? { arrows: true } : { orphans: false }),
      names: (root) => [...(store.of(root).arrows ? ['one'] : []), ...(store.of(root).orphans ? [] : ['two'])],
      meets: () => store.adopt(ROOT, { graph: {} }, 'me'),
    }
  },
  arranged: () => {
    const store = new Arranged(() => ROOT)
    return {
      store,
      add: (name) => store.set(at(name), ['b.md', 'a.md']),
      names: (root) => Object.keys(store.of(root)),
      meets: () => store.adopt(ROOT, { arranged: {} }, 'me'),
    }
  },
}
beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
})
const kept = (open: () => Opened, root = ROOT) => open().names(root).sort()
test.each(Object.entries(stores))(
  '%s: windows that never hear each other keep what the other changed',
  async (_, open) => {
    const [here, there] = [open(), open()]
    await here.add('one')
    settleUp()
    await there.add('two')
    settleUp()
    await here.meets()
    settleUp()
    expect(kept(open)).toEqual(['one', 'two'])
    there.store.moved(at('one'), at('uno'), ROOT)
    const both = there.store instanceof SpaceGraphSettings ? ['one', 'two'] : ['two', 'uno']
    await vi.waitFor(() => expect(kept(open)).toEqual(both))
    here.store.spaceMoved(ROOT, '/moved')
    settleUp()
    expect(kept(open, '/moved')).toEqual(both)
    expect(kept(open)).toEqual([])
  },
)
const byPath = Object.entries(stores).filter(([name]) => name !== 'graph')
test.each(byPath)(
  '%s: a folder deleted, moved or moved away takes along what is under it, and brings it back',
  (_, open) => {
    const all = ['Work/a', 'Work/b', 'Workshop']
    const { store, add, names } = open()
    for (const name of all) void add(name)
    store.gone(at('Work'), ROOT, 'back')
    expect(names(ROOT)).toEqual(['Workshop'])
    open().store.cameBack(at('Work'), ROOT, 'back')
    expect(kept(open)).toEqual(all)
    store.gone(at('Work'), ROOT)
    expect(kept(open)).toEqual(all)
    store.moved(at('Work'), at('Job/Work'), ROOT)
    expect(kept(open)).toEqual(['Job/Work/a', 'Job/Work/b', 'Workshop'])
    store.moved(at('Job/Work'), '/other/Work', ROOT, '/other')
    expect([kept(open), kept(open, '/other')]).toEqual([['Workshop'], ['Work/a', 'Work/b']])
    store.moved('/other/Work', at('Work'), '/other', ROOT)
    expect([kept(open), kept(open, '/other')]).toEqual([all, []])
  },
)
test.each(Object.entries(stores))(
  '%s: a space put back from the trash has what it had, of the last 64',
  async (_, open) => {
    const { store, add } = open()
    for (let at = 0; at < 65; at++) {
      void add('one')
      store.forget(ROOT, `trashed-${at}`)
    }
    void add('one')
    store.forget(ROOT, 'trashed')
    settleUp()
    expect(kept(open)).toEqual([])
    expect(['trashed-1', 'trashed-2'].map((one) => kept(open, one))).toEqual([[], ['one']])
    open().store.spaceMoved('trashed', '/s 2')
    settleUp()
    expect(kept(open, '/s 2')).toEqual(['one'])
  },
)
test('undoing a pin takes back that pin and not one another window made since', () => {
  const [here, there] = [new Bookmarks(() => ROOT), new Bookmarks(() => ROOT)]
  const pin = (path: string) => ({ kind: 'note', path, text: '' }) as const
  here.put(ROOT, [pin('one')])
  there.toggle(pin('two'))
  here.turn(ROOT, [pin('one')], [])
  expect(new Bookmarks(() => ROOT).of(ROOT)).toEqual([pin('two')])
})
