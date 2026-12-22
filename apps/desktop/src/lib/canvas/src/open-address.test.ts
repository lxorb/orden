import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

const opened = vi.hoisted(() => ({ hrefs: [] as string[], paths: [] as string[] }))
vi.mock('../../workspace/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../workspace/src/api')>()),
  openHref: (href: string) => opened.hrefs.push(href),
}))
vi.stubGlobal('localStorage', memoryStorage())
const { run } = await import('./actions')
const { CanvasStore } = await import('./store.svelte')
const { NoteDoc, Tab } = await import('../../documents/src/api')
const { workspace } = await import('../../workspace/src/api')
const ADDRESS = 'https://orden.so/i/abc.png'
function board() {
  const file = (id: string, path: string) => ({
    id,
    type: 'file',
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    file: path,
  })
  const text = JSON.stringify({ nodes: [file('kept', ADDRESS), file('note', 'a.md')], edges: [] })
  const note = new NoteDoc(
    { kind: 'canvas', path: '/space/Board.canvas', name: 'Board.canvas', text, dirty: false },
    () => undefined,
  )
  return new CanvasStore(new Tab(note, 'pane'))
}
test('a card holding an address opens the address, and one holding a path the file', async () => {
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/space' }])
  workspace.activeSpaceId = 's'
  vi.spyOn(workspace, 'openEntry').mockImplementation((path: string) => {
    opened.paths.push(path)
    return Promise.resolve()
  })
  const store = board()
  await run.open(store, { node: 'kept', edge: null } as never, { x: 0, y: 0 })
  expect(opened.hrefs).toEqual([ADDRESS])
  expect(opened.paths).toEqual([])
  await run.open(store, { node: 'note', edge: null } as never, { x: 0, y: 0 })
  expect(opened.paths).toEqual(['/space/a.md'])
})
test.each([
  ['wikipedia.com', 'https://wikipedia.com'],
  ['localhost:3000', 'http://localhost:3000'],
  ['https://wikipedia.com/', 'https://wikipedia.com/'],
  ['https:://wikipedia.com/', 'https:://wikipedia.com/'],
  ['javascript:alert(1)', 'javascript:alert(1)'],
  ['file:///etc/passwd', 'file:///etc/passwd'],
])('a link card saying %j asks for %j', async (url, asked) => {
  opened.hrefs = []
  const store = board()
  store.edit((canvas) => ({
    ...canvas,
    nodes: [{ id: 'link', type: 'link', x: 0, y: 0, width: 100, height: 100, url }],
  }))
  await run.open(store, { node: 'link', edge: null } as never, { x: 0, y: 0 })
  expect(opened.hrefs).toEqual([asked])
})
