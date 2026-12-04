import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ BrowserWindow: Object, session: {} }))
const { chosen, copyStores, storeOf, webOrigins, written } = await import('../src/web-state')
const cookie = (name: string, expires?: number, more: object = {}) => ({
  name,
  value: name,
  domain: 'a.test',
  path: '/',
  ...(expires === undefined ? { session: true } : { expires, session: false }),
  ...more,
})
describe("a tab's web data copied into another store", () => {
  it('names only the stores the CEF build names', () => {
    expect(storeOf('')).toBeNull()
    expect(storeOf(undefined)).toBeNull()
    expect(storeOf('note_0123abc')).toBe('note_0123abc')
    for (const bad of ['note_', 'other_x', 'note_A', 'note_x_', 'note_../x', `note_${'a'.repeat(200)}`])
      expect(() => storeOf(bad)).toThrow()
    expect(copyStores('note_0123456789abcdef', 'note_fedcba9876543210')).toEqual([
      'note_0123456789abcdef',
      'note_fedcba9876543210',
    ])
    expect(() => copyStores('', 'note_fedcba9876543210')).toThrow(/one note/)
    expect(() => copyStores('note_0123456789abcdef', 'space_w')).toThrow(/own store/)
    expect(() => copyStores('note_0123456789abcdef', 'note_0123456789abcdef')).toThrow(/own store/)
    expect(webOrigins(['https://a.test', 'file:///x', 3, 'http://b.test'])).toEqual(['https://a.test', 'http://b.test'])
  })
  it('takes the newer of two cookies, the fresher store on a tie, and never an ended one', () => {
    const from = [cookie('a', 200), cookie('b', 100), cookie('c'), cookie('d', 50), cookie('e', 300)]
    const into = [cookie('a', 100), cookie('b', 200), cookie('c')]
    const names = (picked: { name: string }[]): string[] => picked.map((one) => one.name)
    const [taken, kept] = chosen(from, into, false, 60)
    expect(names(taken)).toEqual(['a', 'e'])
    expect(kept).toBe(2)
    expect(names(chosen(from, into, true, 60)[0])).toEqual(['a', 'c', 'e'])
    expect(names(chosen([cookie('a', 200, { partitionKey: 'https://x.test' })], into, false, 60)[0])).toEqual(['a'])
  })
  it('writes a cookie back on its site, and a session one for a long while', () => {
    expect(written(cookie('a', undefined, { secure: true, httpOnly: true, sameSite: 'Lax' }), 1000)).toEqual({
      name: 'a',
      value: 'a',
      url: 'https://a.test/',
      path: '/',
      secure: true,
      httpOnly: true,
      expires: 1000 + 400 * 24 * 60 * 60,
      sameSite: 'Lax',
    })
    expect(written(cookie('b', 5000, { domain: '.a.test' }), 1000)).toMatchObject({ domain: '.a.test', expires: 5000 })
  })
})
