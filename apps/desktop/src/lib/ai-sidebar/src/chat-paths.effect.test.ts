import { providePort } from '@orden/contracts'
import { beforeEach, expect, test, vi } from 'vitest'
import { disk } from '../../../../test/machine'
import { draw, model, panel } from '../test/stage.svelte'

const [ROOT, OTHER] = ['/Users/me/Work', '/Users/me/Second']
const came = vi.hoisted(() => {
  vi.stubGlobal('__TAURI_INTERNALS__', {})
  vi.stubGlobal('__TAURI_OS_PLUGIN_INTERNALS__', { platform: 'macos' })
  return [] as string[]
})
vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
vi.mock('@tauri-apps/api/path', () => ({ homeDir: () => Promise.resolve('/Users/me') }))
const invoke = <T>(command: string, args?: Record<string, unknown>) => disk.invoke(command, args) as Promise<T>
vi.mock('@tauri-apps/api/core', () => ({ invoke }))
vi.mock('../../files-out/src/api', () => ({
  reveal: (path: string) => Promise.resolve(void came.push(`shown ${path}`)),
  showLabel: () => 'Show in Finder',
}))
const { workspace } = await import('../../workspace/src/api')
await import('../../workspace-ports')
const { links } = await import('../../link-index/src/api')
void (await import('../../launch/src/api')).startup.shown()
const { assetUrl } = await import('../../platform/src/api')
const { menu } = await import('../../ui-kit/src/api')
const Reply = (await import('./Reply.svelte')).default
const menus: string[][] = []
providePort('backend.internal', { invoke })
providePort('shell.notice', { say: (words: string) => void came.push(words) })
vi.spyOn(menu, 'show').mockImplementation((_, event, rows) => {
  event.preventDefault()
  menus.push(rows.flatMap((row) => (row ? [row.label] : [])))
  return menus.length
})
const press = (node: Element | null | undefined, type: 'click' | 'contextmenu', more: MouseEventInit = {}) =>
  node?.dispatchEvent(
    new MouseEvent(type, { bubbles: true, cancelable: true, button: type === 'click' ? 0 : 2, ...more }),
  )
function answered(text: string): HTMLElement[] {
  const { target } = draw(Reply, { turn: model('t1', { kind: 'text', text }), sources: [], last: true, live: false })
  return [...target.querySelectorAll<HTMLElement>('.words :is(a, .chat-path)')]
}
beforeEach(async () => {
  disk.reset()
  disk.files.set(`${ROOT}/Plans/Road map.md`, '# Road map\n\n## Later on\n\nend ^b1\n')
  disk.files.set(`${ROOT}/pic one.png`, 'png')
  disk.files.set(`${ROOT}/a paper.pages`, '{"nodes":[],"edges":[]}')
  disk.files.set(`${ROOT}/a paper.pages.pdf`, '%PDF')
  disk.files.set(`${OTHER}/Plans/Road map.md`, '# Another\n')
  disk.files.set(`${OTHER}/Letter.md`, '# Letter\n')
  workspace.changeSpaces(() => [
    { id: 'w', root: ROOT, name: 'Work' },
    { id: 's', root: OTHER, name: 'Second' },
  ])
  workspace.activeSpaceId = 's'
  await Promise.all([links.build(ROOT), links.build(OTHER)])
  panel.root = ROOT
  for (const list of [came, menus]) list.length = 0
})
const NOTE = `${ROOT}/Plans/Road map.md`
const GONE = 'Could not find this note.'
test.each([
  ['[[Plans/Road map]]', NOTE, null],
  ['[[Road map#Later on]]', NOTE, 2],
  ['[x](Plans/Road%20map.md)', NOTE, null],
  ['[x](Plans/Road%20map#later-on)', NOTE, 2],
  ['[x](Plans/Road%20map.md#^b1)', NOTE, 4],
  ['[x](/Plans/Road%20map.md)', NOTE, null],
  [`[x](<${NOTE}>)`, NOTE, null],
  [`[x](${encodeURI(ROOT)}/Plans/Road%20map#later-on)`, NOTE, 2],
  ['[x](Work/Plans/Road%20map.md)', NOTE, null],
  ['[x](Second/Letter.md)', `${OTHER}/Letter.md`, null],
  ['`Plans/Road map.md`', NOTE, null],
  ['[x](pic%20one.png)', `shown ${ROOT}/pic one.png`, null],
  ['[x](a%20paper.pdf)', `${ROOT}/a paper.pages`, null],
  ['[[a paper.pdf]]', `${ROOT}/a paper.pages`, null],
  ['[x](Plans/Gone.md)', GONE, null],
  [`\`${ROOT}/Plans/Gone.md\``, GONE, null],
])(
  'a link of an AI answer opens what it names in the space of its chat, or says it cannot: %s',
  async (written, place, line) => {
    const opened = () => workspace.tabs.map((one) => one.path)
    for (const tab of [...workspace.tabs]) workspace.close(tab.id, false)
    const [link] = answered(`See ${written} here.`)
    workspace.goto = null
    expect(press(link, 'click')).toBe(false)
    await vi.waitFor(() => expect([...opened(), ...came]).toEqual([place]))
    await vi.waitFor(() => expect(workspace.goto).toEqual(line === null ? null : { path: place, line }))
    expect(disk.files.size).toBe(6)
  },
)
test('a path in an AI answer is marked, opens by Enter and has a menu (#2217)', async () => {
  const paths = answered('Open `Plans/Road map.md`, not `Plans/Gone.md`, then see ~/Downloads/report.zip and Herons.')
  expect(paths.map((one) => one.dataset.path)).toEqual(['Plans/Road map.md', '~/Downloads/report.zip'])
  paths[1]?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await vi.waitFor(() => expect(came).toEqual(['shown /Users/me/Downloads/report.zip']))
  for (const path of paths) expect(press(path, 'contextmenu')).toBe(false)
  const acts = ['Copy text', 'Insert at the caret', 'Save as a note', 'Branch']
  expect(menus).toEqual([['Open in new tab', ...acts], acts])
})
test('a picture of an AI answer is the one of the space of its chat', () => {
  const text = '![x](pic%20one.png)'
  const { target } = draw(Reply, { turn: model('t1', { kind: 'text', text }), sources: [], last: true, live: false })
  expect(target.querySelector('.words img')?.getAttribute('src')).toBe(assetUrl(`${ROOT}/pic one.png`))
})
