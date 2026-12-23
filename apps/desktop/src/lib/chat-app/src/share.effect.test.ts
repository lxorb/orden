import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  sent: [] as unknown[],
  said: [] as string[],
  owes: false,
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
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  method: () => () => 'eA==',
}))
vi.mock('../../share-sheet/src/shown', async (original) => ({
  ...(await original<typeof import('../../share-sheet/src/shown')>()),
  sayShared: (words: string, onopen?: () => void) => {
    world.said.push(words)
    onopen?.()
  },
}))
const { askChat, messagesOf, wordsOf } = await import('./share')
const { ChatNav } = await import('./nav.svelte')
const { shareSheet, shareShown } = await import('../../share-sheet/src/api')
await Promise.all([shareSheet(), shareShown()])
const chats = {
  ready: true,
  accountId: 'ada',
  list: [
    { id: 'c1', space: 'home', name: 'Diary' },
    { id: 'c2', space: 'team', name: 'Team talk' },
    { id: 'c3', space: 'team', name: null },
  ],
  owes: () => world.owes,
}
const share = (...what: unknown[]) => Promise.resolve(`m${String(world.sent.push(what))}`)
const item = (more: object) => ({ name: '', mime: '', size: 0, text: null, ...more })
const pressed = (selector: string) => {
  document.querySelector<HTMLElement>(selector)?.click()
  flushSync()
}
const cleared = () => vi.waitFor(() => expect(document.body.innerHTML).toBe(''))
afterEach(cleared)
beforeEach(() => {
  world.sent = []
  world.said = []
  world.owes = false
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
test('a share goes to the chat chosen in the space chosen as the account here, and the next one starts there', async () => {
  const nav = new ChatNav()
  nav.show('home')
  const done = askChat(SHARE, 'word', nav, chats, share)
  await sheet()
  pressed('[data-share-space="team"]')
  pressed('[data-share-place="c3"]')
  pressed('[data-share-save]')
  await done
  expect(world.sent).toEqual([['c3', { body: 'Huts\n\nhttps://huts.test', account: 'ada' }, []]])
  expect(world.said).toEqual(['Sent to Chat'])
  expect([nav.space, nav.chat]).toEqual(['team', 'c3'])
  await cleared()
  world.owes = true
  const again = askChat(SHARE, 'word', nav, chats, share)
  await sheet()
  expect(document.querySelector<HTMLElement>('[data-share-place].is-on')?.dataset.sharePlace).toBe('c3')
  pressed('[data-share-save]')
  await again
  expect(world.said.at(-1)).toBe('Waiting to send to Chat')
})
test.each([
  ['c2', [10, 2]],
  ['c3', [10, 10, 2]],
])('Save after a part for c2 failed gives %s every part once (lxorb/orden-issues#2556)', async (again, files) => {
  world.spaces = [{ id: 'team', name: 'Team', icon: null, shared: true }]
  const items = Array.from({ length: 12 }, (_, at) => item({ name: `${String(at)}.pdf`, size: 1 }))
  let failing = true
  const flaky: Parameters<typeof askChat>[4] = (chat, draft, files) => {
    if (!world.sent.length || !failing) return share(chat, draft, files.length)
    failing = false
    return Promise.reject(new Error('offline'))
  }
  const done = askChat(JSON.stringify({ subject: '', items }), 'word', new ChatNav(), chats, flaky)
  await sheet()
  pressed('[data-share-place="c2"]')
  pressed('[data-share-save]')
  await vi.waitFor(() => expect(failing).toBe(false))
  await vi.waitFor(() => {
    pressed(`[data-share-place="${again}"]`)
    pressed('[data-share-save]')
    expect(world.sent).toHaveLength(files.length)
  })
  await done
  expect(world.sent.map((one) => (one as unknown[])[2])).toEqual(files)
})
test('Cancel sends nothing', async () => {
  const done = askChat(SHARE, 'word', new ChatNav(), chats, share)
  await sheet()
  pressed('[data-share-cancel]')
  await done
  expect([world.sent, world.said]).toEqual([[], []])
})
test('more files than a message holds go as several, and words too long for one as a file', () => {
  const arrived = {
    action: '',
    subject: '',
    items: Array.from({ length: 12 }, (_, at) => item({ name: `${at}.png`, mime: 'image/png', size: 1 })),
  }
  const bytes = new Map(arrived.items.map((_, at) => [at, new Uint8Array([at])]))
  expect(messagesOf('Look', arrived, bytes).map((one) => [one.body, one.files.length])).toEqual([
    ['Look', 10],
    ['', 2],
  ])
  const long = messagesOf('x'.repeat(20_000), { ...arrived, items: [] }, new Map())
  expect(long.map((one) => [one.body, one.files.map((file) => file.name)])).toEqual([['', ['Shared.txt']]])
  expect(messagesOf('', { ...arrived, items: [] }, new Map())).toEqual([])
  expect(wordsOf({ ...arrived, subject: 'Same', items: [item({ text: 'Same' })] })).toBe('Same')
})
