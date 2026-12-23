import { expect, test, vi } from 'vitest'
import { draw, model, panel } from '../test/stage.svelte'

const ROOT = '/Users/me/Work'
const revealed = vi.hoisted(() => [] as string[])
vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
vi.mock('@tauri-apps/api/path', () => ({ homeDir: () => Promise.resolve('/Users/me') }))
vi.mock('../../platform/src/api', async (actual) => ({
  ...(await actual<typeof import('../../platform/src/api')>()),
  isDesktop: true,
  platform: () => 'macos',
}))
vi.mock('../../files-out/src/api', async (actual) => ({
  ...(await actual<typeof import('../../files-out/src/api')>()),
  reveal: (path: string) => Promise.resolve(void revealed.push(path)),
  showLabel: () => 'Show in Finder',
}))
const { workspace } = await import('../../workspace/src/api')
const { links } = await import('../../link-index/src/api')
const { menu } = await import('../../ui-kit/src/api')
const Reply = (await import('./Reply.svelte')).default
const opened: string[] = []
const menus: string[][] = []
vi.spyOn(links, 'holdsFile').mockImplementation((path) => path === `${ROOT}/Plans/Roadmap.md`)
vi.spyOn(workspace, 'openEntry').mockImplementation((path) => Promise.resolve(void opened.push(path)))
vi.spyOn(menu, 'show').mockImplementation((event, rows) => {
  event.preventDefault()
  menus.push(rows.flatMap((row) => (row ? [row.label] : [])))
  return menus.length
})
const press = (node: Element | null | undefined, type: 'click' | 'contextmenu') =>
  node?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: type === 'click' ? 0 : 2 }))
test('a path in an AI answer is marked, opens as a tab or in the file manager, and has a menu (#2217)', async () => {
  panel.root = ROOT
  workspace.changeSpaces(() => [{ root: ROOT, name: 'Work' } as never])
  const text = 'Open `Plans/Roadmap.md`, then see /Users/me/Downloads/report.zip and Herons.'
  const { target } = draw(Reply, { turn: model('t1', { kind: 'text', text }), sources: [], last: true, live: false })
  const paths = [...target.querySelectorAll<HTMLElement>('.words .chat-path')]
  expect(paths.map((one) => one.dataset.path)).toEqual(['Plans/Roadmap.md', '/Users/me/Downloads/report.zip'])
  const [note, elsewhere] = paths
  expect(press(note, 'click')).toBe(false)
  await vi.waitFor(() => expect(opened).toEqual([`${ROOT}/Plans/Roadmap.md`]))
  press(elsewhere, 'click')
  await vi.waitFor(() => expect(revealed).toEqual(['/Users/me/Downloads/report.zip']))
  expect(opened).toHaveLength(1)
  expect(press(note, 'contextmenu')).toBe(false)
  expect(press(elsewhere, 'contextmenu')).toBe(true)
  expect(press(target.querySelector('.words p'), 'contextmenu')).toBe(true)
  expect(menus).toEqual([['Open in a new tab']])
})
