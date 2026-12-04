import { beforeEach, expect, test, vi } from 'vitest'

interface Opened {
  url: string
  ask: string
  apart?: string | null
}
const world = vi.hoisted(() => ({
  opened: [] as Opened[],
  waiting: [] as unknown,
  heard: new Map<string, (event: { payload: unknown }) => void>(),
  asked: [] as string[],
}))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    openPage: (url: string, ask: string, _opener?: string, apart?: string | null) => {
      world.opened.push(apart === undefined ? { url, ask } : { url, ask, apart })
      return 'tab'
    },
  },
}))
vi.mock('../../platform/src/tauri', () => ({
  invoke: (command: string) => {
    world.asked.push(command)
    return Promise.resolve(world.waiting)
  },
}))
vi.mock('../../platform/src/log', () => ({ log: () => undefined }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    listen: (event: string, handler: (event: { payload: unknown }) => void) => {
      world.asked.push(`listen ${event}`)
      world.heard.set(event, handler)
      return Promise.resolve(() => undefined)
    },
  }),
}))
const { hearPages, showKept, showPages } = await import('./handed')
beforeEach(() => {
  world.opened = []
  world.waiting = []
  world.heard.clear()
  world.asked = []
})
test('listens before it asks, so no page falls between the two', async () => {
  await hearPages()
  expect(world.asked).toEqual(['listen orden://open-pages', 'listen orden://open-page-kept', 'take_startup_pages'])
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
  world.heard.get('orden://open-pages')?.({ payload: ['http://three.example/'] })
  expect(world.opened).toEqual([{ url: 'http://three.example/', ask: 'front' }])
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
test("a page an extension opened in a note's own web data opens in front in that web data", async () => {
  await hearPages()
  world.heard.get('orden://open-page-kept')?.({
    payload: { url: 'https://account.example/authorize?app=x', store: 'note_3f9a0c17e2b4d685' },
  })
  showKept({ url: 'https://shared.example/', store: 'space_0-k3j9x2' })
  expect(world.opened).toEqual([
    { url: 'https://account.example/authorize?app=x', ask: 'front', apart: '3f9a0c17e2b4d685' },
    { url: 'https://shared.example/', ask: 'front', apart: null },
  ])
})
test('nothing but a page on the web opens in a web data of its own', () => {
  showKept({ url: 'javascript:alert(1)', store: 'note_3f9a0c17e2b4d685' })
  showKept({ url: 'https://fine.example/', store: 42 })
  showKept({ url: 'https://fine.example/' })
  showKept(['https://fine.example/'])
  showKept(null)
  expect(world.opened).toEqual([])
})
