import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ArchivedSpaces, DIALS, isTile, ItemMetaStore, sameBookmark, SpaceGraphSettings } from '../src/api'

beforeEach(() => {
  vi.useFakeTimers()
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
describe("a space's graph settings", () => {
  test('with no space open there is nothing to change', () => {
    const settings = new SpaceGraphSettings(() => null)
    const before = settings.here
    settings.set({ depth: DIALS.depth.most })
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
  test('what a file looked like is in one of the lists after every single write, deleted, back and in another space', () => {
    const meta = new ItemMetaStore(() => '/s')
    meta.set('/s/Mine.md', { icon: 'rocket' })
    const put = localStorage.setItem.bind(localStorage)
    const written = vi.spyOn(localStorage, 'setItem').mockImplementation((key, text) => {
      put(key, text)
      expect(JSON.stringify(localStorage)).toContain('rocket')
    })
    meta.gone('/s/Mine.md', '/s', 'mine')
    expect(new ItemMetaStore(() => '/s').itemsOf('/s')).toEqual({})
    meta.cameBack('/s/Mine.md', '/s', 'mine')
    expect(new ItemMetaStore(() => '/s').itemsOf('/s')).toMatchObject({ 'Mine.md': { icon: 'rocket' } })
    const both = new ItemMetaStore((path) => (path.startsWith('/t/') ? '/t' : '/s'))
    both.moved('/s/Mine.md', '/t/Mine.md', '/s', '/t')
    expect(both.itemsOf('/t')).toMatchObject({ 'Mine.md': { icon: 'rocket' } })
    expect(written.mock.calls.length).toBeGreaterThan(3)
  })
  test.each(['gone', 'moved'] as const)(
    'a mark another window set just now is kept when its file is %s here',
    (how) => {
      const at = (path: string | null) => (path?.startsWith('/t') ? '/t' : '/s')
      const [here, there] = [new ItemMetaStore(at), new ItemMetaStore(at)]
      here.set('/s/Other.md', { icon: 'star' })
      there.set('/s/Theirs.md', { icon: 'rocket' })
      if (how === 'moved') here.moved('/s/Theirs.md', '/t/Theirs.md', '/s', '/t')
      else {
        here.gone('/s/Theirs.md', '/s', 'b')
        here.cameBack('/s/Theirs.md', '/s', 'b')
      }
      expect(new ItemMetaStore(at).itemsOf(how === 'moved' ? '/t' : '/s')).toMatchObject({
        'Theirs.md': { icon: 'rocket' },
      })
    },
  )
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
