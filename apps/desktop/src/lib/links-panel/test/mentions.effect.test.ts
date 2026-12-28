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
  const app = mount(Links, { target: document.body, props: { shown: true } })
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
test('a panel out of sight keeps its rows and looks for no mentions until it is seen again', async () => {
  const row = (path: string): Reference => ({ path, name: path, line: 1, text: 'the Plan' })
  const asked = vi.spyOn(links, 'unlinked').mockResolvedValue([row('Diary.md')])
  links.locksSeen = () => ''
  shown.set('path', '/s/Plan.md')
  void links.build('/s')
  const panel = new SvelteMap([['seen', true]])
  const app = mount(Links, {
    target: document.body,
    props: {
      get shown() {
        return panel.get('seen') === true
      },
    },
  })
  flushSync()
  await vi.waitFor(() => expect(names()).toEqual(['Diary']))
  asked.mockClear()
  asked.mockResolvedValue([row('Diary.md'), row('Kit.md')])
  panel.set('seen', false)
  flushSync()
  links.noteSaved('/s/Kit.md', 'the Plan')
  flushSync()
  expect(names()).toEqual(['Diary'])
  expect(asked).not.toHaveBeenCalled()
  panel.set('seen', true)
  flushSync()
  expect(names()).toEqual(['Diary'])
  expect(asked).toHaveBeenCalledOnce()
  await vi.waitFor(() => expect(names()).toEqual(['Diary', 'Kit']))
  panel.set('seen', false)
  flushSync()
  shown.set('path', '/s/Trip.md')
  flushSync()
  expect(names()).toEqual([])
  expect(asked).toHaveBeenCalledOnce()
  await unmount(app)
  vi.restoreAllMocks()
})
test('a save of the note itself looks for nothing, unless it is called something else since', async () => {
  const asked = vi.spyOn(links, 'unlinked').mockResolvedValue([])
  shown.set('path', '/s/Plan.md')
  links.clear()
  const app = mount(Links, { target: document.body, props: { shown: true } })
  const looked = () => {
    flushSync()
    return asked.mock.calls.length
  }
  looked()
  void links.build('/s')
  links.noteSaved('/s/Plan.md', 'one')
  looked()
  asked.mockClear()
  links.noteSaved('/s/Plan.md', 'one two\n\n# Three\n\n[[Diary]]')
  expect(looked()).toBe(0)
  links.noteSaved('/s/Diary.md', 'the Plan')
  expect(looked()).toBe(1)
  links.noteSaved('/s/Plan.md', '---\naliases: [Roadmap]\n---\none')
  expect(looked()).toBe(2)
  await unmount(app)
  vi.restoreAllMocks()
})
test('a panel that was there before the index of its space shows what links to the note', async () => {
  vi.spyOn(links, 'unlinked').mockResolvedValue([])
  shown.set('path', '/s/Plan.md')
  links.clear()
  const app = mount(Links, { target: document.body, props: { shown: true } })
  flushSync()
  expect(names()).toEqual([])
  void links.build('/s')
  flushSync()
  links.noteSaved('/s/Plan.md', 'one')
  links.noteSaved('/s/Kit.md', 'see [[Plan]]')
  flushSync()
  expect(names()).toEqual(['Kit'])
  await unmount(app)
  vi.restoreAllMocks()
})
