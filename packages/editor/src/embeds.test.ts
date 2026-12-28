// @vitest-environment jsdom
import type { EditorView } from '@codemirror/view'
import { renderMarkdown } from '@orden/markdown'
import '@orden/markdown/eager'
import { describe, expect, test, vi } from 'vitest'
import { noteView, typed } from '../test/notes'
import { parsed } from '../test/parsed'
import { type PlacedIndex, setNoteIndex } from './wikilink/notes'

const TABLE = '| Task |\n| --- |\n| Draft |'
const drawn = (view: EditorView, what = 'embed') => view.contentDOM.querySelectorAll(`.orden-${what}`).length
function left(view: EditorView) {
  view.dispatch({ selection: { anchor: 0 }, userEvent: 'select.pointer' })
  parsed(view.state)
}
describe('a note embed on a line of its own is drawn in the editor as in the reading view', () => {
  test.each([
    ['## Plan\n![[A]]', 1],
    ['---\ntags: a\n---\n![[A]]', 1],
    ['Top\n\n---\n![[A]]', 1],
    ['```\ncode\n```\n![[A]]', 1],
    ['Today\n\n![[A]]\n\n![[B]]\n\n![[C]]', 3],
    [`## Standup\n![[A]]\n${TABLE}`, 1],
    ['![[A]]\n<div align="center">\nfooter\n</div>', 1],
    ['## Standup\n![[A]]\n- [ ] first point', 1],
    ['![[A]]\n> said in the meeting', 1],
  ])('%j', (note, count) => {
    expect(renderMarkdown(note, { resolveEmbed: () => 'words' }).split('class="embed"')).toHaveLength(count + 1)
    expect(drawn(noteView(`${note}\n\nx‸`))).toBe(count)
  })
  test.each([
    ['Intro\n\n![[‸]]\n\nend', 'Agenda', 'embed'],
    ['Intro\n\nend\n‸Standup\n![[Agenda]]\n\nend', '\n## ', 'embed'],
    ['## Standup\n![[Agenda]]\n‸\n\nend', '- first point', 'embed'],
    ['Intro\n\n![[Agenda]]\n‸\n\nend', '1. first point', 'embed'],
    ['Intro\n\n![[Agenda]]« draft»', '', 'embed'],
    ['Intro\n\n[toc]« goes here, above the plan»\n\n# One', '', 'toc'],
  ])('and once the caret leaves %j with %j typed', (marked, words, what) => {
    const view = noteView(marked)
    if (!words) typed(view, '')
    for (const letter of words) typed(view, letter)
    left(view)
    expect(drawn(view, what)).toBe(1)
  })
})
describe('the words of an embedded note', () => {
  const PLAN = { path: 'Plan.md', name: 'Plan', headings: [], blocks: [], aliases: [] }
  const space = (words: string, locked = false): PlacedIndex => ({
    notes: [PLAN],
    files: [],
    path: 'Today.md',
    source: () => 'names',
    read: () => Promise.resolve(words),
    locked: () => locked,
    render: (source) => Promise.resolve(`<p>${source}</p>`),
  })
  const words = (view: EditorView) => view.dom.querySelector('.orden-embed-body')?.textContent ?? ''
  async function opened() {
    const view = noteView('Top\n\n![[Plan]]\n\nend‸', { notes: space('first words') })
    await vi.waitFor(() => expect(words(view)).toBe('first words'))
    return view
  }
  test('follow the note they come from', async () => {
    const view = await opened()
    setNoteIndex(view, space('second words'))
    await vi.waitFor(() => expect(words(view)).toBe('second words'))
  })
  test('go once that note is locked', async () => {
    const view = await opened()
    setNoteIndex(view, space('first words', true))
    await vi.waitFor(() => expect(words(view)).toBe('Protected'))
  })
  test('are never asked for while that note is locked', () => {
    const read = vi.fn(() => Promise.resolve('the secret words'))
    const view = noteView('Top\n\n![[Plan]]\n\nend‸', { notes: { ...space('', true), read } })
    expect(words(view)).toBe('Protected')
    expect(read).not.toHaveBeenCalled()
  })
  test('are the block the link names', async () => {
    const plan = '# Plan\n\n- buy milk\n- call the bank ^bank\n  - ask about fees\n- book the trip\n'
    const view = noteView('Top\n\n![[Plan#^bank]]\n\nend‸', { notes: space(plan) })
    await vi.waitFor(() => expect(words(view)).toMatch(/^- call the bank[^]*ask about fees$/))
  })
  test.each([
    ['a held key', false, true],
    ['a plain press', false, false],
    ['a plain press, read-only', true, false],
  ])('hold links that %s opens as the same link in the note', async (_name, readOnly, held) => {
    const links: string[] = []
    const jumps: (string | null)[] = []
    const web = '<a href="https://x.test">docs</a> <a class="wikilink" href="Plan.md">Plan</a>'
    const view = noteView('Top\n\n![[Plan]]\n\nend‸', {
      readOnly,
      notes: { ...space(''), render: () => Promise.resolve(web) },
      openLink: (href) => void links.push(href),
      openNote: (jump) => void jumps.push(jump.path),
    })
    const anchors = () => view.dom.querySelectorAll('.orden-embed-body a[href]')
    await vi.waitFor(() => expect(anchors()).toHaveLength(2))
    for (const anchor of anchors())
      for (const type of ['mousedown', 'mouseup', 'click']) {
        const press = { bubbles: true, cancelable: true, button: 0, ctrlKey: held, metaKey: held }
        const event = new MouseEvent(type, press)
        anchor.dispatchEvent(event)
        if (type === 'click') expect(event.defaultPrevented).toBe(true)
      }
    expect(links).toEqual(readOnly || held ? ['https://x.test'] : [])
    expect(jumps).toEqual(readOnly || held ? ['Plan.md'] : [])
  })
  test('stay in sight while the note around them is typed in and saved', async () => {
    const view = await opened()
    typed(view, ' typed')
    setNoteIndex(view, space('first words'))
    expect(words(view)).toBe('first words')
    expect(view.dom.querySelector('.orden-embed-loading')).toBeNull()
  })
})
test('footnotes of a note and of one embedded in it keep apart in the reading view', () => {
  const page = document.createElement('div')
  page.innerHTML = renderMarkdown('Plan for today.[^1]\n\n![[Recipe]]\n\n[^1]: Buy flour first.\n', {
    footnotes: true,
    blockAnchors: true,
    escapeHtml: true,
    resolveEmbed: () => '# Recipe\n\nBake it.[^1]\n\n[^1]: At 200 degrees.\n',
  })
  const mark = page.querySelector('p > sup.footnote-ref > a')?.getAttribute('href')?.slice(1)
  expect(page.querySelector(`[id="${mark}"]`)?.textContent).toContain('Buy flour first.')
  const ids = [...page.querySelectorAll('[id]')].map((one) => one.id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(page.innerHTML).not.toContain('<ol><section class="footnotes">')
})
