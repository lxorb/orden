import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Parcel } from './outbox'

const world = vi.hoisted(() => ({
  left: [] as Parcel[],
  said: [] as string[],
  flushed: true,
  spaces: [] as { id: string; name: string; icon: null; shared: boolean }[],
}))
vi.mock('../../accounts/src/api', () => ({
  account: {
    get spaces() {
      return world.spaces
    },
    user: { id: 'ada' },
  },
}))
vi.mock('./outbox', () => ({
  leave: (parcels: Parcel[]) => {
    world.left.push(...parcels)
    return Promise.resolve()
  },
  outbox: () => ({ flush: () => Promise.resolve(world.flushed), watch: () => () => undefined }),
}))
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  method: () => undefined,
}))
vi.mock('../../share-sheet/src/shown', async (original) => ({
  ...(await original<typeof import('../../share-sheet/src/shown')>()),
  sayShared: (words: string, onopen?: () => void) => {
    world.said.push(words)
    onopen?.()
  },
}))
const { askChat, parcelsOf, wordsOf } = await import('./share')
const { ChatNav } = await import('./nav.svelte')
const { shareSheet, shareShown } = await import('../../share-sheet/src/api')
await Promise.all([shareSheet(), shareShown()])
const chats = {
  ready: true,
  list: [
    { id: 'c1', space: 'home', name: 'Diary' },
    { id: 'c2', space: 'team', name: 'Team talk' },
    { id: 'c3', space: 'team', name: null },
  ],
  post: () => Promise.resolve(),
  refOf: () => Promise.reject(new Error('unused')),
}
const item = (more: object) => ({ name: '', mime: '', size: 0, text: null, ...more })
const pressed = (selector: string) => {
  document.querySelector<HTMLElement>(selector)?.click()
  flushSync()
}
const cleared = () => vi.waitFor(() => expect(document.body.innerHTML).toBe(''))
afterEach(cleared)
beforeEach(() => {
  world.left = []
  world.said = []
  world.flushed = true
  world.spaces = [
    { id: 'home', name: 'Home', icon: null, shared: false },
    { id: 'team', name: 'Team', icon: null, shared: true },
  ]
  localStorage.clear()
})
const SHARE = JSON.stringify({ subject: 'Huts', items: [item({ text: 'https://huts.test' })] })
async function sheet() {
  await vi.waitFor(() => expect(document.querySelector('[data-share-place]')).not.toBe(null))
  flushSync()
}
test('a share goes to the chat chosen in the space chosen, and the next one starts there', async () => {
  const nav = new ChatNav()
  nav.show('home')
  const done = askChat(SHARE, 'word', nav, chats)
  await sheet()
  pressed('[data-share-space="team"]')
  pressed('[data-share-place="c3"]')
  pressed('[data-share-save]')
  await done
  expect(world.left).toEqual([{ chat: 'c3', body: 'Huts\n\nhttps://huts.test', files: [] }])
  expect(world.said).toEqual(['Sent to Chat'])
  expect([nav.space, nav.chat]).toEqual(['team', 'c3'])
  await cleared()
  world.flushed = false
  const again = askChat(SHARE, 'word', nav, chats)
  await sheet()
  expect(document.querySelector<HTMLElement>('[data-share-place].is-on')?.dataset.sharePlace).toBe('c3')
  pressed('[data-share-save]')
  await again
  expect(world.said.at(-1)).toBe('Waiting to send to Chat')
})
test('Cancel sends nothing', async () => {
  const done = askChat(SHARE, 'word', new ChatNav(), chats)
  await sheet()
  pressed('[data-share-cancel]')
  await done
  expect([world.left, world.said]).toEqual([[], []])
})
test('more files than a message holds go as several, and words too long for one as a file', () => {
  const arrived = {
    action: '',
    subject: '',
    items: Array.from({ length: 12 }, (_, at) => item({ name: `${at}.png`, mime: 'image/png', size: 1 })),
  }
  const bytes = new Map(arrived.items.map((_, at) => [at, new Uint8Array([at])]))
  const parcels = parcelsOf('c1', 'Look', arrived, bytes)
  expect(parcels.map((one) => [one.body, one.files.length])).toEqual([
    ['Look', 10],
    ['', 2],
  ])
  const long = parcelsOf('c1', 'x'.repeat(20_000), { ...arrived, items: [] }, new Map())
  expect(long.map((one) => [one.body, one.files.map((file) => file.name)])).toEqual([['', ['Shared.txt']]])
  expect(parcelsOf('c1', '', { ...arrived, items: [] }, new Map())).toEqual([])
  expect(wordsOf({ ...arrived, subject: 'Same', items: [item({ text: 'Same' })] })).toBe('Same')
})
