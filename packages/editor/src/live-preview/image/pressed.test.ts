import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState, type TransactionSpec } from '@codemirror/state'
import { describe, expect, test } from 'vitest'
import { imageResolver } from '../../images'
import { ordenMarkdownExtensions } from '../../markdown/extensions'
import { parsed } from '../../../test/parsed'
import { deletePicture, pictureAt, pictureReplacer, pictureUrl } from './pressed'

function state(doc: string, readOnly = false) {
  return parsed(
    EditorState.create({
      doc,
      extensions: [
        markdown({ base: markdownLanguage, extensions: ordenMarkdownExtensions }),
        imageResolver.of((src) => `asset://space/${src}`),
        EditorState.readOnly.of(readOnly),
      ],
    }),
  )
}
describe('the picture a press landed on', () => {
  test.each([
    ['a ![a cat](shots/cat.png "t") b', 'shots/cat.png', 'a cat', false],
    ['a <img src="cat.png" alt="a cat" style="zoom:50%"> b', 'cat.png', 'a cat', false],
    ['a ![[cat.png|a cat]] b', 'cat.png', 'a cat', true],
    ['a ![[cat.png|300]] b', 'cat.png', '', true],
  ])('%s', (doc, src, alt, wikilink) => {
    expect(pictureAt(state(doc), 2)).toEqual({ from: 2, to: doc.length - 2, src, alt, wikilink })
  })
  test('is none for a note, a PDF or a link, which are not pictures', () => {
    for (const doc of ['a ![[Plan]] b', 'a ![[paper.pdf]] b', 'a [[cat.png]] b', 'a b c'])
      expect(pictureAt(state(doc), 2), doc).toBeNull()
  })
  test('is loaded through the resolver the note is drawn with', () => {
    const current = state('![](cat.png)')
    const picture = pictureAt(current, 0)
    expect(picture && pictureUrl(current, picture)).toBe('asset://space/cat.png')
  })
  test('tells the resolver when a wikilink named it', () => {
    const asked: (boolean | undefined)[] = []
    const current = parsed(
      EditorState.create({
        doc: '![[cat.png]]',
        extensions: [
          markdown({ base: markdownLanguage, extensions: ordenMarkdownExtensions }),
          imageResolver.of((src, wikilink) => {
            asked.push(wikilink)
            return src
          }),
        ],
      }),
    )
    const picture = pictureAt(current, 0)
    if (picture) pictureUrl(current, picture)
    expect(asked).toEqual([true])
  })
})
describe('pointing it at its cropped copy', () => {
  function run(doc: string, readOnly = false, edit?: { from: number; to?: number; insert: string }) {
    const view = {
      state: state(doc, readOnly),
      dispatch(spec: TransactionSpec) {
        this.state = parsed(this.state.update(spec).state)
      },
    }
    const picture = pictureAt(view.state, 2)
    if (!picture) throw new Error('no picture')
    const replace = pictureReplacer(view, picture)
    if (edit) view.dispatch({ changes: edit })
    return { ran: replace('assets/cut.png'), doc: view.state.doc.toString() }
  }
  test.each([
    ['a ![a cat](cat.png "Tom") b', 'a ![a cat](assets/cut.png "Tom") b'],
    ['a ![a cat|300x200](cat.png) b', 'a ![a cat|300](assets/cut.png) b'],
    ['a ![[cat.png]] b', 'a ![](assets/cut.png) b'],
    ['a ![[cat.png|a cat|300]] b', 'a ![a cat|300](assets/cut.png) b'],
    [
      'a <img src="cat.png" alt="a cat" style="zoom:50%"> b',
      'a <img src="assets/cut.png" alt="a cat" style="zoom:50%"> b',
    ],
    [
      'a <img src="cat.png" width="300" height="200" align="right"> b',
      'a <img src="assets/cut.png" width="300" align="right"> b',
    ],
  ])('keeps the size, words and place of %s', (doc, wanted) => {
    expect(run(doc)).toEqual({ ran: true, doc: wanted })
  })
  test('leaves every other mention of the picture alone', () => {
    expect(run('a ![](cat.png) ![](cat.png)').doc).toBe('a ![](assets/cut.png) ![](cat.png)')
  })
  test('writes nothing once another picture is there, nor in a note nobody can write in', () => {
    const swapped = run('a ![](cat.png) b', false, { from: 6, to: 9, insert: 'dog' })
    expect(swapped).toEqual({ ran: false, doc: 'a ![](dog.png) b' })
    expect(run('a ![](cat.png) b', true)).toEqual({ ran: false, doc: 'a ![](cat.png) b' })
  })
})
describe('deleting it', () => {
  function run(doc: string, readOnly = false, edit?: string) {
    let current = state(doc, readOnly)
    const picture = pictureAt(current, 2)
    if (edit !== undefined) current = current.update({ changes: { from: 0, insert: edit } }).state
    const ran = !!picture && deletePicture(picture)({ state: current, dispatch: (next) => (current = next.state) })
    return { ran, doc: current.doc.toString() }
  }
  test.each([
    ['a ![](cat.png) b', { ran: true, doc: 'a  b' }],
    ['a ![[cat.png]] b', { ran: true, doc: 'a  b' }],
  ])('%j', (input, wanted) => expect(run(input)).toEqual(wanted))
  test('does nothing once the note has moved under it', () => {
    expect(run('a ![](cat.png) b', false, 'xyz')).toEqual({
      ran: false,
      doc: 'xyza ![](cat.png) b',
    })
  })
  test('nor in a note nobody can write in', () => {
    expect(run('a ![](cat.png) b', true)).toEqual({ ran: false, doc: 'a ![](cat.png) b' })
  })
})
