// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import '@orden/markdown/eager'
import { parsed } from '../../test/parsed'
import { noRects } from '../../test/views'
import { editorState } from '../editor'
import { pressedPicture } from '../live-preview/image/pressed'
import { shownInSource } from './draw'
import { loadTableView } from './widget'

const open: EditorView[] = []
const asked: HTMLImageElement[] = []
const heard = new Set<() => void>()
let addresses: Record<string, string> = {}
beforeEach(async () => {
  noRects()
  asked.length = 0
  addresses = {}
  vi.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation(function (this: HTMLImageElement, src) {
    this.setAttribute('src', src)
    asked.push(this)
  })
  await loadTableView()
})
afterEach(() => {
  for (const view of open.splice(0)) view.destroy()
  vi.restoreAllMocks()
})
function shown(...cells: string[]): EditorView {
  const doc = `intro\n\n| name | note |\n| - | - |\n${cells.map((one) => `| ${one} | plain |\n`).join('')}\nend\n`
  const view = new EditorView({
    state: parsed(
      editorState({
        doc,
        selection: { anchor: doc.length },
        resolveImage: (src, wikilink) => addresses[src] ?? `${wikilink ? 'named' : 'written'}:${src}`,
        imageNotes: {
          note: () => null,
          heard: (listener) => {
            heard.add(listener)
            return () => heard.delete(listener)
          },
        },
      }),
    ),
    parent: document.body,
  })
  open.push(view)
  return view
}
const frame = () => new Promise((done) => requestAnimationFrame(done))
async function arrive(kind: 'load' | 'error' = 'load') {
  for (const one of asked.splice(0)) one.dispatchEvent(new Event(kind))
  await frame()
}
const cellsOf = (view: EditorView) => [...view.contentDOM.querySelectorAll<HTMLElement>('td')]
const firstCell = (view: EditorView): HTMLElement => {
  const [cell] = cellsOf(view)
  if (!cell) throw new Error('no cell')
  cell.tabIndex = 0
  return cell
}
const pictures = (within: HTMLElement) =>
  [...within.querySelectorAll('img')]
    .filter((one) => !one.closest('[hidden]'))
    .map((one) => [one.getAttribute('src'), one.alt, one.style.width])
describe('a picture in a table cell', () => {
  test.each([
    ['![[x.png]]', ['named:x.png', '', '']],
    ['![[x.png\\|200]]', ['named:x.png', '', '200px']],
    ['![[x.png\\|a cat\\|200]]', ['named:x.png', 'a cat', '200px']],
    ['![](x.png)', ['written:x.png', '', '']],
    ['![a cat\\|120](<a b.png>)', ['written:a b.png', 'a cat', '120px']],
    ['![](https://example.com/a.png)', ['written:https://example.com/a.png', '', '']],
    ['<img src="x.png" alt="a cat" width="80" />', ['written:x.png', 'a cat', '80px']],
  ])('%s is drawn once it has loaded', async (source, wanted) => {
    const view = shown(source)
    expect(pictures(firstCell(view))).toEqual([])
    await arrive()
    expect(pictures(firstCell(view))).toEqual([wanted])
    expect(firstCell(view).textContent).not.toContain('[')
    expect(firstCell(view).querySelector('.orden-image-tools, .orden-image-handle')).toBeNull()
  })
  test('keeps the words around it, and a linked one its link', async () => {
    const view = shown('before ![](x.png) after', '[![](y.png)](https://orden.so)')
    await arrive()
    const [first, , second] = cellsOf(view)
    expect(first?.childNodes[1]?.textContent).toBe('before ')
    expect(first?.lastChild?.textContent).toBe(' after')
    expect(second?.querySelector('a[href="https://orden.so"] img')).not.toBeNull()
  })
  test('a press beside it lands beside it in the source', async () => {
    const source = 'a ![said](x.png) bc'
    const view = shown(source)
    await arrive()
    const cell = firstCell(view)
    const at = (letters: number) => shownInSource(cell, source, letters)
    const named = cell.querySelector('.orden-cell-picture')?.textContent.length ?? 0
    expect([at(1), at(2 + named + 2)]).toEqual([1, source.length - 1])
  })
  test('names the file that is not there', async () => {
    const view = shown('![[gone.png]]')
    await arrive('error')
    expect(firstCell(view).querySelector('.is-broken .orden-image-missing')?.textContent).toBe('gone.png')
  })
  test('gives way to its source while the cell is edited, and comes back at once', async () => {
    const view = shown('![[x.png]]')
    await arrive()
    const before = view.state.doc.toString()
    const cell = firstCell(view)
    cell.getBoundingClientRect = () => new DOMRect(0, 0, 320, 240)
    cell.focus()
    expect(cell.textContent).toBe('![[x.png]]')
    expect([cell.style.minWidth, cell.style.height]).toEqual(['320px', '240px'])
    cell.blur()
    await Promise.resolve()
    expect(pictures(cell)).toEqual([['named:x.png', '', '']])
    expect([cell.style.minWidth, cell.style.height]).toEqual(['', ''])
    expect(view.state.doc.toString()).toBe(before)
  })
  test('is asked for again only when it was missing', async () => {
    const view = shown('![[x.png]]', '![[y.png]]')
    for (const one of asked.splice(0)) one.dispatchEvent(new Event(one.src.endsWith('x.png') ? 'error' : 'load'))
    await frame()
    const resolved = vi.fn()
    addresses = new Proxy({}, { get: (_, name) => void resolved(name) })
    for (const listener of heard) listener()
    expect(resolved.mock.calls).toEqual([['x.png']])
    addresses = { 'x.png': 'blob:x' }
    for (const listener of heard) listener()
    expect(asked.map((one) => one.getAttribute('src'))).toEqual(['blob:x'])
    await arrive()
    expect(pictures(firstCell(view))).toEqual([['blob:x', '', '']])
  })
  test('is never taken for a picture of the note itself', async () => {
    const view = shown('![[x.png]]')
    await arrive()
    expect(pressedPicture(view, firstCell(view).querySelector('img'))).toBeNull()
  })
  test('stops listening with its table', () => {
    const view = shown('![[x.png]]')
    const before = heard.size
    view.dispatch({ changes: { from: 0, to: view.state.doc.length } })
    expect(heard.size).toBe(before - 1)
  })
  test('a video address is the card of the video, which loads nothing until it is pressed', () => {
    const cell = firstCell(shown('![](https://www.youtube.com/watch?v=dQw4w9WgXcQ)'))
    const card = cell.querySelector<HTMLElement>('.embed-web')
    expect(cell.textContent).toBe('YouTube')
    expect([asked.length, cell.querySelectorAll('iframe').length]).toEqual([0, 0])
    card?.querySelector('a')?.click()
    expect(card?.querySelector('iframe')?.src).toContain('youtube-nocookie.com/embed/dQw4w9WgXcQ')
  })
})
