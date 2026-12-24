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
test('the mentions of one note are never shown under another', async () => {
  const answers = new Map<string, (rows: Reference[]) => void>()
  vi.spyOn(links, 'unlinked').mockImplementation((path) => new Promise((done) => answers.set(path, done)))
  const app = mount(Links, { target: document.body })
  flushSync()
  answers.get('/s/Plan.md')?.([{ path: 'Diary.md', name: 'Diary.md', line: 1, text: 'the Plan' }])
  await vi.waitFor(() => expect(names()).toEqual(['Diary']))
  shown.set('path', '/s/Trip.md')
  flushSync()
  expect(names()).toEqual([])
  answers.get('/s/Trip.md')?.([{ path: 'Kit.md', name: 'Kit.md', line: 1, text: 'the Trip' }])
  await vi.waitFor(() => expect(names()).toEqual(['Kit']))
  await unmount(app)
  vi.restoreAllMocks()
})
