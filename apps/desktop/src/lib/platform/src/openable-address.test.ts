import { afterEach, describe, expect, test, vi } from 'vitest'
import { openableAddress, openExternal } from './tauri'

const WIKIPEDIA = 'https://wikipedia.com/'
afterEach(() => vi.unstubAllGlobals())
describe('the address a written link opens', () => {
  test.each([
    'https:://wikipedia.com/',
    'https::://wikipedia.com/',
    'https::wikipedia.com/',
    'https:wikipedia.com/',
    'https:/wikipedia.com/',
    'https:///wikipedia.com/',
    'https:\\\\wikipedia.com/',
    'HTTPS://wikipedia.com/',
    '//wikipedia.com/',
    WIKIPEDIA,
  ])('%j is wikipedia.com', (written) => expect(openableAddress(written)).toBe(WIKIPEDIA))
  test.each([
    'http://localhost:3000',
    'https://x.dev/a::b//c?d=https:://e',
    'https://me:word@x.dev/',
    'mailto:a@b.dev',
    'tel:+41441234567',
  ])('%j stays as written', (written) => expect(openableAddress(written)).toBe(written))
  test('a domain in another script is one page, written or encoded', () => {
    const hosts = ['https:://例子.com/', encodeURI('https://例子.com/')].map(
      (written) => new URL(openableAddress(written) ?? '').hostname,
    )
    expect(hosts).toEqual(['xn--fsqu00a.com', 'xn--fsqu00a.com'])
  })
  test.each(['https:', 'https://', 'https:://', '//', 'https://:80', 'https:://:80', 'https://wiki pedia.com'])(
    '%j names no page',
    (written) => expect(openableAddress(written)).toBeNull(),
  )
  test.each([
    'javascript:alert(1)',
    'javascript:://alert(1)',
    'JavaScript::alert(1)',
    ' javascript:alert(1)',
    'java\nscript:alert(1)',
    'file:///etc/passwd',
    'file:://etc/passwd',
    'file::/etc/passwd',
    'data:text/html,x',
    'vbscript::x',
    'blob:https://x.dev/1',
    'view-source:https://x.dev',
    'smb:://server/share',
    'orden:://open?path=x',
    'orden-todo:://open',
    'ms-settings::x',
    'httpsx:://x.dev',
    'localhost:3000',
    'wikipedia.com',
    './Other note.md',
    '/etc/passwd',
    '',
  ])('%j opens nothing', async (written) => {
    const open = vi.fn()
    vi.stubGlobal('window', { open })
    expect(openableAddress(written)).toBeNull()
    expect(await openExternal(written)).toBe(false)
    expect(open).not.toHaveBeenCalled()
  })
  test.each([
    'https::javascript:alert(1)',
    'https:file:///etc/passwd',
    'https:://orden://open',
    '//javascript:alert(1)',
  ])('%j never becomes another scheme', (written) =>
    expect(openableAddress(written) ?? 'https://').toMatch(/^https:\/\//),
  )
})
