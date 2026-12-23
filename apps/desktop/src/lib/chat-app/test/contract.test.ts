import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { ChatNav, hostFor, linkIn, openHanded, WIDE } from '../src/api'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => held.get(key) ?? null,
  setItem: (key: string, value: string) => void held.set(key, value),
  removeItem: (key: string) => void held.delete(key),
  key: (index: number) => [...held.keys()][index] ?? null,
  get length() {
    return held.size
  },
  clear: () => held.clear(),
})
const A = `c_${'a'.repeat(32)}`
const B = `c_${'b'.repeat(32)}`
const CHATS = [
  { id: A, space: 'home' },
  { id: B, space: 'work' },
]
describe('the Orden Chat shell', () => {
  test('is a door and its own navigation, so loading the api draws nothing', async () => {
    expect(Object.keys(await import('../src/api')).sort()).toEqual([
      'ChatNav',
      'WIDE',
      'hostFor',
      'linkIn',
      'loadChatApp',
      'openHanded',
      'watchHanded',
      'watchPhone',
    ])
    expect(WIDE).toBe(600)
  })
  test('reaches no workspace, tabs or files', () => {
    const src = join(import.meta.dirname, '..', 'src')
    const reached = readdirSync(src).flatMap((name) =>
      [...readFileSync(join(src, name), 'utf8').matchAll(/from '\.\.\/\.\.\/([a-z-]+)\/src\/api'/g)].map(
        (found) => found[1],
      ),
    )
    expect([...new Set(reached)].sort()).toEqual([
      'accounts',
      'glyphs',
      'phone-kit',
      'platform',
      'share-sheet',
      'ui-controls',
      'ui-kit',
      'undo-toast',
    ])
  })
  test('shows one space at a time, the first the account has until one is chosen, and keeps the choice', () => {
    const nav = new ChatNav()
    nav.settle(['home', 'work'])
    expect(nav.space).toBe('home')
    nav.show('work')
    nav.settle(['home', 'work'])
    expect(nav.space).toBe('work')
    expect(new ChatNav().space).toBe('work')
    nav.settle(['home'])
    expect(nav.space).toBe('home')
  })
  test('lists the chats of the space shown alone, and opens one by its id', () => {
    const nav = new ChatNav()
    nav.show('home')
    const host = hostFor(nav, () => CHATS)
    expect(host.here(CHATS).map((one) => one.id)).toEqual([A])
    host.openEntry({ id: A, space: 'home' }, 'm1')
    expect([nav.chat, nav.message, host.isOpen({ id: A, space: 'home' })]).toEqual([A, 'm1', true])
  })
  test('goes back from a chat to the list, then out of the app, and switching space closes the chat', () => {
    const nav = new ChatNav()
    nav.open(A, 'home')
    expect(nav.deep).toBe(true)
    expect(nav.back()).toBe(true)
    expect([nav.chat, nav.back()]).toEqual([null, false])
    nav.open(A, 'home')
    nav.show('work')
    expect(nav.chat).toBeNull()
  })
  test('the chat offers its own Back on a phone, and none while the list sits beside it', () => {
    const nav = new ChatNav()
    const { back } = hostFor(nav, () => CHATS)
    nav.open(A, 'home')
    expect(back.shown()).toBe(true)
    nav.beside = true
    expect(back.shown()).toBe(false)
    nav.beside = false
    back.go()
    expect([nav.chat, back.shown()]).toEqual([null, false])
  })
  test('a push link and a chat link open the chat at its message, in its own space', () => {
    const nav = new ChatNav()
    nav.show('home')
    const host = hostFor(nav, () => CHATS)
    host.followHref(`orden-chat://chat/${B}?message=m9`)
    expect([nav.space, nav.chat, nav.message]).toEqual(['work', B, 'm9'])
    host.followHref(`orden://chat/${A}/m2`)
    expect([nav.space, nav.chat, nav.message]).toEqual(['home', A, 'm2'])
    expect(nav.follow(`orden-chat://chat/c_${'c'.repeat(32)}`, CHATS)).toBe(false)
    expect(nav.chat).toBe(A)
  })
  test('a pressed push opens its chat once the chats are there, and anything else opens nothing', async () => {
    const link = `orden-chat://chat/${B}?message=m9`
    expect(linkIn(JSON.stringify({ link, open: 'x' }))).toBe(link)
    for (const said of ['', 'null', '[]', '{"link":7}']) expect(linkIn(said)).toBe('')
    const nav = new ChatNav()
    const store = { ready: false, list: CHATS }
    const opening = openHanded(link, nav, store)
    expect(nav.chat).toBeNull()
    store.ready = true
    expect(await opening).toBe(true)
    expect([nav.space, nav.chat, nav.message]).toEqual(['work', B, 'm9'])
    expect(await openHanded('', nav, store)).toBe(false)
    expect(await openHanded(`orden-chat://chat/c_${'c'.repeat(32)}`, nav, store)).toBe(false)
  })
})
