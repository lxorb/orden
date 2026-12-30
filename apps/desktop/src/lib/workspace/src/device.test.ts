import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'
import { DeviceView } from './device.svelte'

let store: Storage
beforeEach(() => {
  store = memoryStorage()
  vi.stubGlobal('localStorage', store)
})
describe('the icon a space wears', () => {
  test('is remembered, by folder rather than by id', () => {
    const view = new DeviceView()
    view.setIcon('/Notes', 'GraduationCap')
    expect(view.iconOf('/Notes')).toBe('GraduationCap')
    expect(new DeviceView().iconOf('/Notes')).toBe('GraduationCap')
  })
  test('and a space that chose none says so, which is what draws its letter', () => {
    expect(new DeviceView().iconOf('/Notes')).toBeNull()
  })
  test('follows the folder when it is renamed', () => {
    const view = new DeviceView()
    view.setIcon('/Uni', 'GraduationCap')
    view.follow({ op: 'moved', from: '/Uni', to: '/University', kind: 'space', root: '/Uni' })
    expect(view.iconOf('/Uni')).toBeNull()
    expect(view.iconOf('/University')).toBe('GraduationCap')
  })
  test('is taken away by choosing none', () => {
    const view = new DeviceView()
    view.setIcon('/Notes', 'Book')
    view.setIcon('/Notes', null)
    expect(view.iconOf('/Notes')).toBeNull()
    expect(new DeviceView().iconOf('/Notes')).toBeNull()
  })
})
describe('the colour a space is drawn in', () => {
  test('comes down with the icon, and the account is the one copy', () => {
    const view = new DeviceView()
    view.setIcon('/Notes', 'Book', 'violet')
    expect(view.applyIcon('/Notes', 'Book', 'teal')).toBeNull()
    expect(view.tintOf('/Notes')).toBe('teal')
    expect(new DeviceView().tintOf('/Notes')).toBe('teal')
  })
  test('so a colour taken off on another machine is taken off here', () => {
    const view = new DeviceView()
    view.setIcon('/Notes', 'Book', 'violet')
    expect(view.applyIcon('/Notes', 'Book', null)).toBeNull()
    expect(view.tintOf('/Notes')).toBeNull()
    expect(view.iconOf('/Notes')).toBe('Book')
  })
  test('stays when the account has no column for it, and asks to be sent up', () => {
    const view = new DeviceView()
    view.setIcon('/Notes', 'Book', 'violet')
    expect(view.applyIcon('/Notes', 'Book')).toBe('violet')
    expect(view.tintOf('/Notes')).toBe('violet')
  })
  test('and a space with no colour here has nothing to send', () => {
    const view = new DeviceView()
    view.setIcon('/Notes', 'Book')
    expect(view.applyIcon('/Notes', 'Book')).toBeNull()
  })
  test('goes with the icon it was drawing', () => {
    const view = new DeviceView()
    view.setIcon('/Notes', 'Book', 'violet')
    expect(view.applyIcon('/Notes', null, null)).toBeNull()
    expect(view.iconOf('/Notes')).toBeNull()
    expect(view.tintOf('/Notes')).toBeNull()
  })
  test('follows the folder when it is renamed, the way the icon does', () => {
    const view = new DeviceView()
    view.setIcon('/Uni', 'GraduationCap', 'teal')
    view.follow({ op: 'moved', from: '/Uni', to: '/University', kind: 'space', root: '/Uni' })
    expect(view.tintOf('/Uni')).toBeNull()
    expect(view.tintOf('/University')).toBe('teal')
  })
})
describe('where the list of a space was scrolled to', () => {
  test('follows the space when it is renamed, also after a restart', () => {
    vi.useFakeTimers()
    const view = new DeviceView()
    view.setListAt('/Uni', 240)
    view.follow({ op: 'moved', from: '/Uni', to: '/University', kind: 'space', root: '/Uni' })
    vi.runAllTimers()
    vi.useRealTimers()
    expect(view.listAt('/University')).toBe(240)
    expect(new DeviceView().listAt('/University')).toBe(240)
    expect(new DeviceView().listAt('/Uni')).toBe(0)
  })
})
describe('the notes last open for reading', () => {
  const held = ['/N/a.md', '/N/f/b.md', '/N/c.md']
  const [file, folder] = [{ kind: 'file', root: '/N' } as const, { kind: 'folder', root: '/N' } as const]
  test.each<[string, Parameters<DeviceView['readingFollows']>[0], string[]]>([
    ['renamed', { op: 'moved', from: '/N/a.md', to: '/N/z.md', ...file }, ['/N/z.md', '/N/f/b.md', '/N/c.md']],
    ['in a folder moved', { op: 'moved', from: '/N/f', to: '/N/g', ...folder }, ['/N/a.md', '/N/g/b.md', '/N/c.md']],
    ['whose name another takes', { op: 'moved', from: '/N/x.md', to: '/N/a.md', ...file }, held.slice(1)],
    ['made anew', { op: 'created', path: '/N/a.md', ...file }, held.slice(1)],
    ['deleted for good', { op: 'removed', path: '/N/f', ...folder }, ['/N/a.md', '/N/c.md']],
    ['written anew by another program', { op: 'created', path: '/N/a.md', outside: true, ...file }, held],
  ])('are followed when one is %s', (_how, op, left) => {
    const view = new DeviceView()
    for (const path of held) view.lastReading(path, true)
    view.readingFollows(op)
    const reads = [...held, '/N/z.md', '/N/g/b.md', '/N/x.md'].filter((path) => new DeviceView().opensReading(path))
    expect(reads.sort()).toEqual([...left].sort())
  })
  test('go into the trash with their note or folder and come back with it, wherever that is', () => {
    const view = new DeviceView()
    for (const path of held) view.lastReading(path, true)
    view.readingFollows({ op: 'removed', path: '/N/f', back: 't', ...folder })
    view.readingFollows({ op: 'created', path: '/N/f/b.md', outside: true, ...file })
    expect(view.opensReading('/N/f/b.md')).toBe(false)
    view.readingFollows({ op: 'created', path: '/N/f 2', back: 't', ...folder })
    expect(['/N/a.md', '/N/f/b.md', '/N/f 2/b.md'].map((path) => view.opensReading(path))).toEqual([true, false, true])
  })
  test('are the last thousand', () => {
    store.setItem('orden:reading', JSON.stringify(Array.from({ length: 1000 }, (_, at) => `/N/${at}.md`)))
    const view = new DeviceView()
    view.lastReading('/N/new.md', true)
    expect(JSON.parse(store.getItem('orden:reading') ?? '[]')).toHaveLength(1000)
    expect([view.opensReading('/N/new.md'), view.opensReading('/N/999.md')]).toEqual([true, false])
  })
})
describe('storage that arrives after the store was built', () => {
  test('is read on the second asking, which is the plugin', () => {
    const view = new DeviceView()
    expect(view.iconOf('/Uni')).toBeNull()
    expect(view.recent).toEqual([])
    store.setItem('orden:icons', JSON.stringify({ '/Uni': 'GraduationCap' }))
    store.setItem('orden:recent', JSON.stringify(['/Uni/Lecture.md']))
    store.setItem('orden:expanded', JSON.stringify({ '/Uni': true }))
    view.reread()
    expect(view.iconOf('/Uni')).toBe('GraduationCap')
    expect(view.recent).toEqual(['/Uni/Lecture.md'])
    expect(view.isExpanded('/Uni')).toBe(true)
  })
  test('and does not undo what was chosen while it was on its way', () => {
    const view = new DeviceView()
    view.setIcon('/Notes', 'Book')
    view.reread()
    expect(view.iconOf('/Notes')).toBe('Book')
  })
  test('reads nonsense as nothing written', () => {
    store.setItem('orden:icons', '{oh no')
    const view = new DeviceView()
    expect(view.icons).toEqual({})
  })
})
describe('folding the whole list', () => {
  test('shuts every row of the one space and leaves the others as they were', () => {
    const view = new DeviceView()
    view.expand('/Notes/A')
    view.expand('/Notes/A/B')
    view.expand('/Other/C')
    view.foldUnder('/Notes')
    expect(view.expanded).toEqual({ '/Other/C': true })
    expect(JSON.parse(store.getItem('orden:expanded') ?? '{}')).toEqual({ '/Other/C': true })
  })
  test('does not take a space whose name only starts the same way', () => {
    const view = new DeviceView()
    view.expand('/Notebook/A')
    view.foldUnder('/Note')
    expect(view.isExpanded('/Notebook/A')).toBe(true)
  })
})
describe('the folders remembered open', () => {
  const opened = (...paths: string[]) => {
    const view = new DeviceView()
    for (const path of paths) view.expand(path)
    return view
  }
  test('forget a folder that was deleted, and everything open under it', () => {
    const view = opened('/s/a', '/s/a/b', '/s/ab')
    view.follow({ op: 'removed', path: '/s/a', kind: 'folder', root: '/s' })
    expect(view.expanded).toEqual({ '/s/ab': true })
    expect(new DeviceView().expanded).toEqual({ '/s/ab': true })
  })
  test('and every one of a space that went', () => {
    const view = opened('/s/a', '/t/a')
    view.follow({ op: 'removed', path: '/s', kind: 'space', root: '/s' })
    expect(view.expanded).toEqual({ '/t/a': true })
  })
  test('follow a folder that was moved or renamed', () => {
    const view = opened('/s/a', '/s/a/b')
    view.follow({ op: 'moved', from: '/s/a', to: '/s/c', kind: 'folder', root: '/s' })
    expect(view.expanded).toEqual({ '/s/c': true, '/s/c/b': true })
  })
  test('are checked against a listing of one space, and the others left alone', () => {
    const view = opened('/s/a', '/s/gone', '/s/Case', '/t/x')
    const listed: Record<string, string> = { '/s/a': '/s/a', '/s/Case': '/s/case' }
    view.keepOpen('/s', (path) => listed[path] ?? null)
    expect(view.expanded).toEqual({ '/s/a': true, '/s/case': true, '/t/x': true })
    expect(new DeviceView().expanded).toEqual(view.expanded)
  })
})
