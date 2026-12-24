import { flushSync, mount, unmount } from 'svelte'
import { SvelteMap } from 'svelte/reactivity'
import { expect, test, vi } from 'vitest'
import { links, type Reference } from '../../link-index/src/api'

const shown = new SvelteMap([['path', '/s/Plan.md']])
vi.mock('../../workspace/src/api', () => ({
  howFor: vi.fn(),
  tabAsk: vi.fn(),
  middleOpens: vi.fn(),
  workspace: {
    activeSpace: { root: '/s' },
    graphSettings: { here: { attachments: false } },
    itemMeta: { of: () => ({}) },
    folderIcons: { iconOf: () => null, tintOf: () => null },
    entryAt: () => null,
    spaces: [],
    tabs: [],
    get panelTab() {
      return { path: shown.get('path') }
    },
  },
}))
const { default: Links } = await (await import('../src/api')).loadLinksPanel()
const names = () => [...document.querySelectorAll('.hit .orden-row-label')].map((one) => one.textContent)
test('the mentions of one note are never shown under another, nor once a note was locked since they were read', async () => {
  const answers = new Map<string, (rows: Reference[]) => void>()
  vi.spyOn(links, 'unlinked').mockImplementation((path) => new Promise((done) => answers.set(path, done)))
  links.locksSeen = () => shown.get('locks') ?? ''
  const app = mount(Links, { target: document.body })
  flushSync()
  answers.get('/s/Plan.md')?.([{ path: 'Diary.md', name: 'Diary.md', line: 1, text: 'the Plan' }])
  await vi.waitFor(() => expect(names()).toEqual(['Diary']))
  shown.set('path', '/s/Trip.md')
  flushSync()
  expect(names()).toEqual([])
  answers.get('/s/Trip.md')?.([{ path: 'Kit.md', name: 'Kit.md', line: 1, text: 'the Trip' }])
  await vi.waitFor(() => expect(names()).toEqual(['Kit']))
  shown.set('locks', '/s/Kit.md')
  flushSync()
  expect(names()).toEqual([])
  answers.get('/s/Trip.md')?.([{ path: 'Open.md', name: 'Open.md', line: 1, text: 'the Trip' }])
  await vi.waitFor(() => expect(names()).toEqual(['Open']))
  await unmount(app)
  vi.restoreAllMocks()
})
