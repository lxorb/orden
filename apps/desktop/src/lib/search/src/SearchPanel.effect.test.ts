import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import type { Entry } from '@orden/contracts'
import type { Hit } from '@orden/scan/search/match'
import { taskHash } from '@orden/bases'

let still = false
vi.mock('../../platform/src/api', async (real) => ({
  ...(await real<object>()),
  dur: (ms: number) => (still ? 0 : ms),
}))
vi.mock('../../sharing/src/api', async (real) => ({
  ...(await real<object>()),
  canWriteAt: (path: string) => path !== '/theirs',
}))
const { search } = await import('./panel.svelte')
const { workspace } = await import('../../workspace/src/api')
const SearchPanel = (await import('./SearchPanel.svelte')).default
const PAPER = '/space/Paper.pdf'
const page = (page: number): Hit => ({
  path: PAPER,
  name: 'Paper.pdf',
  page,
  line: 0,
  text: `tulip on page ${page}`,
  ranges: [],
})
let target: HTMLElement | undefined
let shown: ReturnType<typeof mount> | undefined
afterEach(() => {
  if (shown) void unmount(shown)
  target?.remove()
  search.clear()
  workspace.changeSpaces(() => [])
  vi.restoreAllMocks()
})
function panel(): HTMLElement {
  const into = document.createElement('div')
  document.body.append(into)
  target = into
  shown = mount(SearchPanel, { target: into, props: {} })
  flushSync()
  return into
}
test('a paper found on more than one page shows a row for each page', () => {
  const into = panel()
  search.found = [page(1), page(2)]
  flushSync()
  const rows = [...into.querySelectorAll('.orden-row-meta')].map((row) => row.textContent)
  expect(rows).toEqual(['Page 1', 'Page 2'])
})
test.each([false, true])(
  'the field to replace with has the keyboard, and gives it back (stillness %s)',
  async (now) => {
    still = now
    vi.spyOn(workspace, 'activeSpace', 'get').mockReturnValue({ id: 's', name: 's', root: '/space' })
    const into = panel()
    const [field] = into.querySelectorAll<HTMLInputElement>('input.query')
    field?.focus()
    search.toggleReplace()
    flushSync()
    const replacing = document.activeElement
    expect(replacing).not.toBe(field)
    expect(replacing?.matches('input.query')).toBe(true)
    replacing?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    flushSync()
    expect(document.activeElement).toBe(field)
  },
)
test('a space that can only be read shows nothing of a replacement begun in another', () => {
  workspace.changeSpaces(() => [
    { id: 'own', name: 'Own', root: '/space' },
    { id: 'theirs', name: 'Theirs', root: '/theirs' },
  ])
  workspace.activeSpaceId = 'own'
  const into = panel()
  search.toggleReplace()
  const ticks = (space: string) => {
    workspace.activeSpaceId = space
    flushSync()
    search.found = [{ path: '/space/Garden.md', name: 'Garden.md', line: 1, text: 'a tulip', ranges: [] }]
    flushSync()
    return into.querySelectorAll('.tick').length
  }
  expect(ticks('own')).toBe(1)
  expect(ticks('theirs')).toBe(0)
  expect(search.replacing).toBe(false)
  expect(ticks('own')).toBe(1)
  search.closeReplace()
})
const folder = (path: string, children: Entry[] = []): Entry => ({
  name: path.split('/').at(-1) ?? '',
  path,
  is_dir: true,
  modified: 0,
  created: 0,
  children,
})
test('the arrows walk the values offered from either end, and the one reached stays reached when others come', () => {
  workspace.changeSpaces(() => [{ id: 'own', name: 'Own', root: '/space' }])
  workspace.activeSpaceId = 'own'
  workspace.tree = folder('/space', [folder('/space/Bulbs'), folder('/space/Ferns')])
  const into = panel()
  const field = into.querySelector<HTMLInputElement>('input.query')
  if (!field) throw new Error('no field')
  const press = (key: string) => {
    field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    flushSync()
  }
  const type = (words: string) => {
    field.focus()
    field.value = words
    field.setSelectionRange(words.length, words.length)
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
  }
  const lit = () => into.querySelector('[role=option][aria-selected=true]')?.textContent.trim()
  type('ta')
  const names = [...into.querySelectorAll('[role=option]')].map((one) => one.textContent.trim())
  expect(names.length).toBeGreaterThan(1)
  expect(lit()).toBeUndefined()
  expect(field.hasAttribute('aria-activedescendant')).toBe(false)
  press('ArrowUp')
  expect(lit()).toBe(names.at(-1))
  type('path:')
  expect(lit()).toBe('Bulbs/')
  press('ArrowDown')
  workspace.tree = folder('/space', [folder('/space/Acorns'), folder('/space/Bulbs'), folder('/space/Ferns')])
  flushSync()
  expect(lit()).toBe('Ferns/')
  press('Enter')
  expect(search.text).toBe('path:Ferns/')
  workspace.tree = null
})
test.each([
  ['whole' as const, [], ['Nothing found']],
  ['whole' as const, [page(1)], []],
  ['unread' as const, [], ['Some notes could not be read']],
  ['unread' as const, [page(1)], []],
  ['slow' as const, [], ['Pattern too slow to search']],
  ['slow' as const, [page(1)], ['Pattern too slow to search']],
])('a search that ended %s says so', (ended, found, words) => {
  const into = panel()
  search.text = '/(a+)+b/'
  search.ended = ended
  search.found = found
  flushSync()
  expect([...into.querySelectorAll('.empty-text')].map((one) => one.textContent)).toEqual(words)
  expect(into.querySelectorAll('.hit')).toHaveLength(found.length)
})
test('ticking a task in the results names the task it showed, so a note edited since ticks that task or none', async () => {
  const ticks = vi.spyOn(workspace, 'toggleTaskAt').mockResolvedValue(false)
  const into = panel()
  search.found = [{ path: '/space/List.md', name: 'List.md', line: 3, text: '- [ ] buy milk', ranges: [] }]
  flushSync()
  into.querySelector<HTMLInputElement>('input.orden-checkbox')?.click()
  await vi.waitFor(() => expect(ticks).toHaveBeenCalled())
  expect(ticks).toHaveBeenCalledWith('/space/List.md', 3, taskHash('buy milk'))
})
test('a hit is landed on where its line is now, and a hit whose note is gone moves nothing', async () => {
  const open = vi.spyOn(workspace, 'open').mockResolvedValue()
  const note = vi.spyOn(workspace, 'documentAt').mockReturnValue(null)
  const into = panel()
  search.found = [{ path: '/space/Garden.md', name: 'Garden.md', line: 1, text: 'a tulip', ranges: [] }]
  flushSync()
  const press = async (times: number) => {
    into.querySelector<HTMLElement>('.hit')?.click()
    await vi.waitFor(() => expect(note).toHaveBeenCalledTimes(times))
  }
  await press(1)
  expect(workspace.goto).toBeNull()
  note.mockReturnValue({ text: 'new\nnew\n  a tulip\nend\na tulip' } as never)
  await press(2)
  expect(open).toHaveBeenCalledTimes(2)
  expect(workspace.goto).toEqual({ path: '/space/Garden.md', line: 2 })
  workspace.goto = null
})
