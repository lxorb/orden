// @vitest-environment jsdom
import { renderMarkdown } from '@orden/markdown'
import '@orden/markdown/eager'
import { describe, expect, test } from 'vitest'
import { noteState } from '../../test/notes'
import { buildBlockDecorations } from '../live-preview/blocks'
import { buildDecorations } from '../live-preview/decorate'
import { linkAt } from './at'
import { EmbedFileWidget, embedOfBlock, embedWidget } from './embed'
import { jumpAt } from './follow'
import type { PlacedIndex, NoteRef } from './notes'

const note = (path: string, more: Partial<NoteRef> = {}): NoteRef => ({
  path,
  name: (path.split('/').pop() ?? path).replace(/\.[^.]+$/, ''),
  headings: [],
  blocks: [],
  aliases: [],
  ...more,
})
const SPACE: PlacedIndex = {
  notes: [
    note('Plan.md', { headings: ['Today'], aliases: ['Roadmap'] }),
    note('ideas/Plan.md'),
    note('ideas/Spark.md'),
    note('Old.md', { archived: true }),
    note('Mémo für Später.md'),
    note('日本語のノート.md'),
    note('Recipe.url'),
  ],
  files: ['paper.pdf', 'reading/Deep Learning.pdf', 'Recipe.url', 'Soup.webloc', 'Sketch.pages', 'Board.canvas'],
  path: 'Plan.md',
  source: () => 'names',
  read: () => Promise.resolve(null),
  drawFile: () => () => undefined,
}
const state = (marked: string) => noteState(marked, { notes: SPACE })
const away = (doc: string) => state(`${doc}\n\nx‸`)
function concealed(marked: string): string[] {
  const now = state(marked)
  const out: string[] = []
  buildDecorations(now).atomic.between(0, now.doc.length, (from, to) => void out.push(now.sliceDoc(from, to)))
  return out
}
function blocks(marked: string): string[] {
  const now = state(marked)
  const out: string[] = []
  buildBlockDecorations(now).between(0, now.doc.length, (from, to) => void out.push(now.sliceDoc(from, to)))
  return out
}
function links(doc: string): string[] {
  const now = away(doc)
  const out: string[] = []
  buildDecorations(now).decorations.between(0, now.doc.length, (from, to, { spec }) => {
    const { class: look = '', attributes } = spec as { class?: string; attributes?: Record<string, string> }
    if (!look.includes('orden-link')) return
    const state = /orden-link-(\w+)/.exec(look)?.[1]
    out.push([now.sliceDoc(from, to), attributes?.['data-note'], state].filter(Boolean).join(' < '))
  })
  return out
}
describe('a link in the live preview', () => {
  test.each([
    ['see [[Plan]] now', ['Plan < Plan'], ['[[', ']]']],
    ['see [[Plan|the plan]] now', ['the plan < Plan'], ['[[Plan|', ']]']],
    ['[[ Plan ]]', ['Plan < Plan'], ['[[ ', ' ]]']],
    ['[[Plan| ]]', ['Plan < Plan'], ['[[', '| ]]']],
    ['![[Plan]] here', ['Plan < Plan'], ['![[', ']]']],
    ['[[ideas/Plan.md]]', ['ideas/Plan.md < ideas/Plan.md'], ['[[', ']]']],
    ['[[Plan#Today]]', ['Plan#Today < Plan#Today'], ['[[', ']]']],
    ['[[Plan#^abc]]', ['Plan#^abc < Plan#^abc'], ['[[', ']]']],
    ['[[#Today]]', ['#Today < #Today'], ['[[', ']]']],
    ['[[Roadmap]]', ['Roadmap < Roadmap'], ['[[', ']]']],
    ['[[Nowhere]]', ['Nowhere < Nowhere < missing'], ['[[', ']]']],
    ['[[Old]]', ['Old < Old < archived'], ['[[', ']]']],
    ['[[Mémo für Später]]', ['Mémo für Später < Mémo für Später'], ['[[', ']]']],
    ['[[日本語のノート]]', ['日本語のノート < 日本語のノート'], ['[[', ']]']],
    ['[the plan](ideas/Plan.md)', ['the plan < ideas/Plan.md'], ['[', ']', '(', 'ideas/Plan.md', ')']],
    ['[docs](https://x.dev)', ['docs'], ['[', ']', '(', 'https://x.dev', ')']],
    ['[[]] [[a]b]]', [], []],
    ['[[a\nb]]', [], []],
    ['[single]', [], []],
    ['```\n[[Note]]\n```', [], ['```', '```']],
  ])('%j', (doc, wanted, hidden) => {
    expect(links(doc)).toEqual(wanted)
    expect(concealed(`${doc}\n\nx‸`)).toEqual(hidden)
  })
  test('is source again while the caret is in it, and is none when escaped or in code', () => {
    expect(concealed('see [[Plan|the ‸plan]] now')).toEqual([])
    expect([...links('\\[[Plan]]'), ...links('`[[Plan]]`')]).toEqual([])
  })
  test.each([
    ['A paragraph. ^abc123\n\nx‸', [' ^abc123']],
    ['A par‸agraph. ^abc123', []],
    ['^on-its-own\n\nx‸', ['^on-its-own']],
    ['x^2 is a^b\n\nx‸', []],
    ['```\nxor eax ^abc\n```\n\nx‸', ['```', '```']],
  ])('the name a block carries is hidden in %j', (marked, wanted) => expect(concealed(marked)).toEqual(wanted))
})
describe('the link under a position', () => {
  test('is found from inside it and from either edge, and nowhere else', () => {
    const now = state('see [[Plan#Today]] now')
    for (const at of [4, 8, 18]) expect(linkAt(now, at)).toMatchObject({ target: 'Plan', heading: 'Today' })
    for (const at of [2, 20]) expect(linkAt(now, at)).toBeNull()
  })
  test.each([
    ['[a](ideas/Plan.md)', { kind: 'markdown', target: 'ideas/Plan.md', heading: null, alias: 'a' }],
    ['[S](C%23.md#a%20b)', { target: 'C#.md', heading: 'a b' }],
    ['[x](a%20(1).md)', { target: 'a (1).md' }],
  ])('of %j', (doc, wanted) => expect(linkAt(state(doc), 2)).toMatchObject(wanted))
  const nowhere = { heading: null, block: null, page: null, kind: 'wikilink' }
  test.each([
    ['[[ideas/Spark#Later]]', { ...nowhere, path: 'ideas/Spark.md', target: 'ideas/Spark', heading: 'Later' }],
    ['[[paper.pdf#page=3]]', { ...nowhere, path: 'paper.pdf', target: 'paper.pdf', page: 3 }],
    ['[[PAPER.PDF]]', { ...nowhere, path: 'paper.pdf', target: 'PAPER.PDF' }],
    ['[[missing.pdf#page=1]]', { ...nowhere, path: null, target: 'missing.pdf', page: 1 }],
    ['[[Nowhere]]', { ...nowhere, path: null, target: 'Nowhere' }],
    ['[[#Today]]', { ...nowhere, path: 'Plan.md', target: '', heading: 'Today' }],
  ])('%j goes there', (doc, wanted) => expect(jumpAt(state(doc), 4)).toEqual(wanted))
})
describe('an embed', () => {
  test.each(['Plan', 'paper.pdf#page=3', 'Board.canvas'])('of %j on a line of its own is drawn there', (inner) => {
    expect(blocks(`one\n\n![[${inner}]]\n\ntwo‸`)).toEqual([`![[${inner}]]`])
    for (const marked of [`one\n\n![[‸${inner}]]\n\ntwo`, `one\n![[${inner}]]\ntwo‸`, `see ![[${inner}]]\n\nx‸`])
      expect(blocks(marked), marked).toEqual([])
  })
  test('beside another on its line is a link, not one note named across both', () => {
    for (const doc of ['![[A]] ![[B]]', '![[a.png]] and ![[B]]', '![[A|first]] then ![[B]]']) {
      expect(blocks(`${doc}\n\nx‸`)).toEqual([])
      expect(embedOfBlock(state(doc), 0, doc.length)).toBeNull()
    }
  })
  test.each(['pic.png', 'clip.mp3', 'demo.mp4', 'demo.webm'])('of %j is drawn wherever it stands', (name) => {
    expect(blocks(`one\n\n![[${name}]]\n\ntwo‸`)).toEqual([])
    expect(concealed(`one\n\n![[${name}]]\n\ntwo‸`)).toEqual([`![[${name}]]`])
    expect(concealed(`one\n\n![[‸${name}]]\n\ntwo`)).toEqual([])
  })
  test.each(['Recipe.url', 'Recipe', 'Soup.webloc', 'Sketch.pages'])(
    'of %j, a file that opens in a tab of its own, is a link here and in the reading view',
    (name) => {
      expect(blocks(`![[${name}]]\n\nx‸`)).toEqual([])
      const html = renderMarkdown(`![[${name}]]\n`, {
        resolveEmbed: () => '[InternetShortcut]\nURL=https://example.com/soup\n',
        resolveLink: ({ target }) => ({ href: `/space/${target}` }),
      })
      if (name !== 'Recipe') expect(html).toContain(`href="/space/${name}"`)
    },
  )
  test.each([
    ['Deep Learning.pdf#page=3', { kind: 'pdf', path: 'reading/Deep Learning.pdf', page: 3 }],
    ['paper.pdf', { kind: 'pdf', path: 'paper.pdf', page: null }],
    ['Board.canvas', { kind: 'canvas', path: 'Board.canvas', page: null }],
    ['missing.pdf', null],
  ])('of %j asks the app to draw %j', (inner, wanted) => {
    const now = state(`![[${inner}]]`)
    const widget = embedWidget(now, embedOfBlock(now, 0, now.doc.length)!)
    expect(widget instanceof EmbedFileWidget && widget.drawing()).toEqual(wanted)
  })
})
