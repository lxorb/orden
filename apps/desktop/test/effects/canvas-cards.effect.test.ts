import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { flushHeldEdits } from '@orden/contracts'
import { createEditor, EditorView, noteIndexEffect } from '@orden/editor'
import { scanNote, scanShortcut } from '@orden/scan/note'
import { withLook } from '../look'
import { idle } from './settle'

const ROOT = '/space'
const LINK = '[InternetShortcut]\nURL=https://example.com/soup\n'
const NOTES: Record<string, string> = {
  'Plan.md': '# Plan\n\nThe opening words.\n\n## Later\n\nThe later words. ^later\n\n## Last\n\nThe last words.\n',
  'Journal/Day.md': '# Day\n\n![](../assets/3f2a9c.png)\n\n![](pics/sea.png)\n',
  'Trip.md': '# Trip\n\n![[beach.png|300]]\n\n![](dune.png)\n\nWords after.\n',
}
const FILES: Record<string, string> = {
  'Trip.canvas': '{"nodes":[{"id":"a","type":"text","text":"inner","x":0,"y":0,"width":10,"height":10}],"edges":[]}',
  'Books.base': 'views:\n  - type: table\n    name: All\n',
  'Recipe.url': LINK,
  'Recipe.webloc':
    '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>URL</key><string>https://example.com/soup</string></dict></plist>\n',
}
const PICTURES = ['assets/3f2a9c.png', 'Journal/pics/sea.png', 'pics/sea.png', 'kept/beach.png', 'kept/dune.png']
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  invoke: withLook((command: string, args?: { path?: string }) => {
    const at = (args?.path ?? '').slice(ROOT.length + 1)
    if (command === 'read_note') return Promise.resolve(NOTES[at] ?? FILES[at] ?? null)
    if (command !== 'scan_links') return Promise.resolve(undefined)
    return Promise.resolve({
      notes: [...Object.entries(NOTES).map(([path, words]) => scanNote(path, words)), scanShortcut('Recipe.url', LINK)],
      files: [...Object.keys(FILES), ...PICTURES],
    })
  }),
}))
const { links, notePicture } = await import('../../src/lib/link-index/src/api')
const { startup } = await import('../../src/lib/launch/src/api')
const CanvasNode = (await import('../../src/lib/canvas/src/CanvasNode.svelte')).default
const { readingHtml } = await import('../../src/lib/reading/src/render')
const { toMarkdown } = await import('../../src/lib/export/src/markdown')
const TRIP = `${ROOT}/Trip.md`
const trip = NOTES['Trip.md']!
const parent = document.createElement('div')
const early = createEditor({
  parent,
  doc: trip,
  resolveImage: (src) => notePicture(src, TRIP, trip),
  notes: links.index(TRIP),
})
const building = links.build(ROOT)
void startup.shown()
await building
const open: (() => void)[] = []
afterEach(() => {
  for (const close of open.splice(0)) close()
  document.body.replaceChildren()
})
function shown(node: object, more: object = {}): HTMLElement {
  const target = document.body.appendChild(document.createElement('div'))
  const card = mount(CanvasNode, {
    target,
    props: {
      node: { id: 'n1', x: 0, y: 0, width: 400, height: 400, ...node },
      canvasPath: `${ROOT}/Board.canvas`,
      trusted: true,
      root: ROOT,
      picked: false,
      editing: false,
      offset: { x: 0, y: 0 },
      ...more,
    } as never,
  })
  open.push(() => void unmount(card, { outro: false }))
  flushSync()
  return target
}
async function cardFor(file: string, subpath?: string): Promise<HTMLElement> {
  const target = shown({ type: 'file', file, subpath })
  for (let round = 0; round < 20 && !target.querySelector('.card, img'); round++) await idle(25)
  return target
}
test.each([
  ['Trip.canvas', '"nodes"'],
  ['Books.base', 'views:'],
  ['Recipe.url', 'InternetShortcut'],
  ['Recipe.webloc', 'URLhttps:'],
])('%s on a board is not drawn as its raw file', async (file, raw) => {
  expect((await cardFor(file)).textContent).not.toContain(raw)
})
test('a web link embedded in a note is not drawn as its raw file', async () => {
  expect(await readingHtml({ text: '![[Recipe]]\n', path: `${ROOT}/Plan.md` }, 'light', true)).not.toContain('URL=')
})
test.each(['#Later', '#^later'])('a note card naming %s shows that part alone', async (part) => {
  const words = (await cardFor('Plan.md', part)).textContent
  expect(words).toContain('The later words.')
  expect(words).not.toMatch(/opening|last words/)
})
test("a note card on a board shows the note's own pictures, not their namesakes", async () => {
  const pictures = [...(await cardFor('Journal/Day.md')).querySelectorAll('img')].map((one) => one.getAttribute('src'))
  expect(pictures[0]).toContain(`${ROOT}/assets/3f2a9c.png`)
  expect(pictures[1]).toContain(`${ROOT}/Journal/pics/sea.png`)
})
test('a note drawn before the index landed finds its pictures once it has', async () => {
  early.dispatch({ effects: noteIndexEffect(links.index(TRIP)) })
  await idle(50)
  const pictures = [...parent.querySelectorAll('img')].map((one) => one.getAttribute('src') ?? '')
  expect(pictures.filter((src) => src.includes('.png'))).toEqual([
    '/asset/space/kept/beach.png',
    '/asset/space/kept/dune.png',
  ])
  early.destroy()
})
test('a sized picture embed exports as the picture, not its name or its size', () => {
  const words = toMarkdown(trip, { link: (link) => links.relativeTarget(link, TRIP) })
  expect(words).toContain('![](kept/beach.png)')
  expect(words.split('\n')).not.toContain('300')
})
test('words written in two cards at once are both handed over, and still by the one left open', () => {
  const given: string[] = []
  const [one, two] = ['one', 'two'].map((words) => {
    const target = shown(
      { id: words, type: 'text', text: words },
      { picked: true, editing: true, ontext: (now: string) => given.push(now) },
    )
    return EditorView.findFromDOM(target.querySelector<HTMLElement>('.editor')!)!
  })
  const type = (view: EditorView, insert: string) => view.dispatch({ changes: { from: view.state.doc.length, insert } })
  type(one!, ' more')
  type(two!, ' more')
  expect(given).toEqual([])
  flushHeldEdits()
  expect([...given].sort()).toEqual(['one more', 'two more'])
  open.pop()?.()
  flushSync()
  type(one!, ' again')
  flushHeldEdits()
  expect(given.at(-1)).toBe('one more again')
})
