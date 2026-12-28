// @vitest-environment jsdom
import { describe, expect, test } from 'vitest'
import { createEditor, type StateOptions } from './editor'
import { type ImageSink, receiveImages, wordsBesidePicture } from './images'
import { SharedDoc } from './shared'
import type { PlacedIndex } from './wikilink/notes'
import { keptViews } from '../test/views'

const PICTURE = [new File([new Uint8Array([1])], 'a.png', { type: 'image/png' })]
const open = keptViews()
function surface(doc: string, caret: number, options: Partial<StateOptions> = {}) {
  const note = new SharedDoc(doc)
  const view = createEditor({ parent: document.body, shared: note, selection: { anchor: caret }, ...options })
  open.push(view)
  return {
    note,
    view,
    get doc() {
      return note.text.toString()
    },
    type: (from: number, insert: string, to = from) =>
      view.dispatch({
        changes: { from, to, insert },
        selection: { anchor: from + insert.length },
        userEvent: 'input.type',
      }),
  }
}
function heldSink(): { sink: ImageSink; settle: (path: string) => void } {
  let settle: (path: string) => void = () => undefined
  const sink: ImageSink = () => new Promise((resolve) => (settle = resolve))
  return { sink, settle: (path) => settle(path) }
}
test('a picture lands where it was put, whatever is written and shown until it is stored', async () => {
  const { sink, settle } = heldSink()
  const editor = surface('one two three\n', 4)
  const writing = receiveImages(editor.view, PICTURE, sink)
  editor.type(4, 'and ')
  editor.note.arrived([{ from: 0, to: 0, insert: 'theirs ' }])
  new SharedDoc('another note').join(editor.view)
  settle('assets/a.png')
  await writing
  expect(editor.doc).toBe('theirs one ![](assets/a.png)and two three\n')
})
describe('a dropped picture', () => {
  test('is not written at all once the note refuses changes', async () => {
    const editor = surface('one two three\n', 0, { readOnly: true })
    await expect(receiveImages(editor.view, PICTURE, () => Promise.resolve('assets/a.png'))).rejects.toThrow()
    expect(editor.doc).toBe('one two three\n')
  })
  test('writes nothing when the host stored nothing', async () => {
    const editor = surface('one\n', 2)
    await receiveImages(editor.view, PICTURE, () => Promise.resolve(null))
    expect(editor.doc).toBe('one\n')
  })
  test('ignores files the note cannot show', async () => {
    const editor = surface('one\n', 2)
    const other = [
      new File([new Uint8Array([1])], 'a.txt', { type: 'text/plain' }),
      new File([new Uint8Array([1])], 'a.zip', { type: 'application/zip' }),
    ]
    await receiveImages(editor.view, other, () => Promise.resolve('assets/a.png'))
    expect(editor.doc).toBe('one\n')
  })
})
describe('a dropped file that is not a picture', () => {
  const file = (name: string, type: string) => new File([new Uint8Array([1])], name, { type })
  test('is embedded by its name, the way Obsidian writes a dropped file', async () => {
    const editor = surface('one two\n', 4)
    const dropped = [
      file('paper one.pdf', 'application/pdf'),
      file('talk.mp3', 'audio/mpeg'),
      file('demo.mp4', 'video/mp4'),
    ]
    await receiveImages(editor.view, dropped, (one) => Promise.resolve(`assets/${one.name}`))
    expect(editor.doc).toBe('one ![[paper one.pdf]]\n![[talk.mp3]]\n![[demo.mp4]]two\n')
  })
  test('sits beside the pictures dropped with it, in the order they came', async () => {
    const editor = surface('', 0)
    const dropped = [file('a.png', 'image/png'), file('b.pdf', '')]
    await receiveImages(editor.view, dropped, (one) => Promise.resolve(`../assets/${one.name}`))
    expect(editor.doc).toBe('![](../assets/a.png)\n![[b.pdf]]')
  })
  test('kept under its hash, still says its own name', async () => {
    const editor = surface('', 0)
    const dropped = [file('Quarterly report.pdf', 'application/pdf')]
    await receiveImages(editor.view, dropped, () => Promise.resolve('../assets/3fa9c0d1e2b3a4f5.pdf'))
    expect(editor.doc).toBe('![[3fa9c0d1e2b3a4f5.pdf|Quarterly report.pdf]]')
  })
})
describe('a dropped file named like another file in the space', () => {
  const file = (name: string) => new File([new Uint8Array([1])], name, { type: 'application/pdf' })
  const space = (files: string[]): { notes: PlacedIndex } => ({
    notes: { notes: [], files, path: 'Notes/Today.md', source: () => 'names', read: () => Promise.resolve(null) },
  })
  test('is embedded by its path in the space, so the link opens this one', async () => {
    const editor = surface('', 0, space(['report.pdf']))
    await receiveImages(editor.view, [file('report.pdf')], () => Promise.resolve('../assets/report.pdf'))
    expect(editor.doc).toBe('![[assets/report.pdf]]')
  })
  test('by its name when its path holds a mark a link reads as its end', async () => {
    const editor = surface('', 0, space(['report.pdf']))
    await receiveImages(editor.view, [file('report.pdf')], () => Promise.resolve('../C# tips/report.pdf'))
    expect(editor.doc).toBe('![[report.pdf]]')
  })
  test('and by its name alone when no other file has it', async () => {
    const editor = surface('', 0, space(['assets/report.pdf', 'other.pdf']))
    await receiveImages(editor.view, [file('report.pdf')], () => Promise.resolve('../assets/report.pdf'))
    expect(editor.doc).toBe('![[report.pdf]]')
  })
})
describe('a picture whose name a link would read as something else', () => {
  test('is written so the link stays one', async () => {
    const editor = surface('', 0)
    await receiveImages(editor.view, PICTURE, () => Promise.resolve('assets/1) scan#2.png'))
    expect(editor.doc).toBe('![](assets/1%29%20scan%232.png)')
  })
})
describe('a picture beside words on the clipboard', () => {
  const STYLE = '<html><head><style>td{}</style></head><body><!--StartFragment-->'
  test.each([
    [`${STYLE}<table><tr><td>Bob</td></tr></table>`, true, 'Bob'],
    [`${STYLE}<p>word&nbsp;</p>`, true, 'word'],
    ['', true, 'Name\tAge\nBob\t3'],
    ['', false, ''],
    ['<img src="https://x.co/a.png" alt="a">', false, ''],
    ['<img src="https://x.co/a.png" alt="a">', false, 'a'],
    [`${STYLE}<p><img src="a.png"></p>`, false, 'a.png'],
    ['', false, 'photo.png'],
  ])('%j', (input, wanted, extra) => expect(wordsBesidePicture(input, extra)).toEqual(wanted))
})
describe('a bracket in a picture attribute', () => {
  test('is no words', () => {
    expect(wordsBesidePicture('<img src="a.png" alt="Cat > dog">', 'Cat > dog')).toBe(false)
  })
})
