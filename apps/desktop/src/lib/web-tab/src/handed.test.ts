import { beforeEach, expect, test, vi } from 'vitest'

interface Opened {
  url: string
  ask: string
  kept?: { apart: string | null; inPrivate: boolean }
}
const world = vi.hoisted(() => ({
  opened: [] as Opened[],
  waiting: [] as unknown[],
  heard: null as (() => void) | null,
  asked: [] as string[],
  shown: [] as unknown[],
}))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    openPage: (url: string, ask: string, _opener?: string, kept?: { apart: string | null; inPrivate: boolean }) => {
      world.opened.push(kept ? { url, ask, kept } : { url, ask })
      return 'tab'
    },
  },
}))
vi.mock('../../platform/src/tauri', async (original) => ({
  ...(await original<object>()),
  invoke: (command: string, args: { shown: unknown }) => {
    world.asked.push(command)
    if (args.shown !== null) world.shown.push(args.shown)
    return Promise.resolve(world.waiting.length ? { id: world.waiting.length, what: world.waiting.shift() } : null)
  },
}))
vi.mock('../../platform/src/log', () => ({ log: () => undefined }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    listen: (event: string, handler: () => void) => {
      world.asked.push(`listen ${event}`)
      world.heard = handler
      return Promise.resolve(() => undefined)
    },
  }),
}))
const { hearPages, showPages } = await import('./handed')
const { leave } = await import('../../parting/src/api')
const { takesHanded } = await import('../../platform/src/api')
beforeEach(() => {
  world.opened = []
  world.waiting = []
  world.heard = null
  world.asked = []
  world.shown = []
})
test('listens before it asks, so no page falls between the two', async () => {
  await hearPages()
  expect(world.asked).toEqual(['listen orden://open-pages', 'take_startup'])
})
test('the pages the app was started for open as tabs in front, in order', async () => {
  world.waiting = ['https://one.example/', 'https://two.example/a?b=1']
  await hearPages()
  expect(world.opened).toEqual([
    { url: 'https://one.example/', ask: 'front' },
    { url: 'https://two.example/a?b=1', ask: 'front' },
  ])
})
test('and so does a page that arrives while it runs', async () => {
  await hearPages()
  world.waiting = ['http://three.example/']
  world.heard?.()
  await vi.waitFor(() => expect(world.opened).toEqual([{ url: 'http://three.example/', ask: 'front' }]))
})
test('what hangs holds up nothing after it, and a page that is leaving neither takes nor tells what it shows', async () => {
  world.waiting = ['hangs', 'quick', 'late']
  const showing = new Map<unknown, () => void>()
  const all = takesHanded('pages', (what) => new Promise<void>((done) => showing.set(what, done)))()
  await vi.waitFor(() => expect([...showing.keys()]).toEqual(['hangs', 'quick', 'late']))
  showing.get('quick')?.()
  await vi.waitFor(() => expect(world.shown).toEqual([2]))
  world.asked = []
  leave(true)
  showing.get('hangs')?.()
  showing.get('late')?.()
  await all
  leave(false)
  expect([world.shown, world.asked]).toEqual([[2], []])
})
test('nothing but a page on the web opens anything', () => {
  showPages([
    'file:///C:/Users/me/Notes/Idea.md',
    'C:\\Users\\me\\Notes\\Idea.md',
    'javascript:alert(1)',
    'orden://open?path=Idea.md',
    'https://tauri.localhost/',
    42,
    null,
    'https://fine.example/',
  ])
  showPages('https://not-a-list.example/')
  showPages(null)
  expect(world.opened).toEqual([{ url: 'https://fine.example/', ask: 'front' }])
})
test("an extension's own page it opened by itself is a tab too, and no other of its scheme", () => {
  const page = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop/welcome.html?installed'
  showPages([page, 'chrome-extension://not-an-id/welcome.html', 'chrome://settings/'])
  expect(world.opened).toEqual([{ url: page, ask: 'front' }])
})
test("a page an extension opened in a note's own web data, or privately, opens in front where it was opened", async () => {
  world.waiting = [
    { url: 'https://account.example/authorize?app=x', store: 'note_3f9a0c17e2b4d685', private: false },
    { url: 'https://private.example/', store: null, private: true },
    'https://shared.example/',
  ]
  await hearPages()
  expect(world.opened).toEqual([
    {
      url: 'https://account.example/authorize?app=x',
      ask: 'front',
      kept: { apart: '3f9a0c17e2b4d685', inPrivate: false },
    },
    { url: 'https://private.example/', ask: 'front', kept: { apart: null, inPrivate: true } },
    { url: 'https://shared.example/', ask: 'front' },
  ])
})
test('nothing but a page on the web opens where it was opened, and never in other web data than it names', () => {
  showPages([
    { url: 'javascript:alert(1)', store: 'note_3f9a0c17e2b4d685', private: false },
    { url: 'https://fine.example/', store: 42, private: false },
    { url: 'https://fine.example/', store: 'note_3f9a0c17e2b4d685', private: true },
    { url: 'https://fine.example/', store: 'note_3f9a0c17e2b4d685' },
    { url: 'https://fine.example/' },
    null,
  ])
  expect(world.opened).toEqual([])
})
test("a page opened in web data that is not a note's own opens in the global web data, not nowhere", () => {
  showPages([
    { url: 'https://space.example/', store: 'space_0-k3j9x2', private: false },
    { url: 'https://site.example/', store: 'site_github.com', private: false },
  ])
  expect(world.opened).toEqual([
    { url: 'https://space.example/', ask: 'front', kept: { apart: null, inPrivate: false } },
    { url: 'https://site.example/', ask: 'front', kept: { apart: null, inPrivate: false } },
  ])
})
