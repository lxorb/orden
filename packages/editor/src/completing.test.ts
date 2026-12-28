// @vitest-environment jsdom
import { startCompletion } from '@codemirror/autocomplete'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import '@orden/markdown/eager'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { noteView, press, shown, typed } from '../test/notes'
import { completing } from './completing'
import { loadCompletion } from './modes'
import { setBlocks } from './slash'
import { setSnippets } from './snippets'
import type { PlacedIndex } from './wikilink/notes'

test('the popup leaves Ctrl+Space to the app and keeps its own keys', () => {
  for (const pairs of [false, true]) {
    const bound = EditorState.create({ extensions: completing(pairs) })
      .facet(keymap)
      .flat()
    expect(bound.some((binding) => binding.key === 'Ctrl-Space')).toBe(false)
    for (const key of ['Escape', 'ArrowDown', 'ArrowUp', 'Enter']) {
      expect(
        bound.some((binding) => binding.key === key),
        key,
      ).toBe(true)
    }
  }
})
test('Escape right after a word is typed goes on to what is around the editor', () => {
  const view = new EditorView({ extensions: completing(false) })
  startCompletion(view)
  expect(press(view, 'Escape')).toBe(false)
  view.destroy()
})
const list = (view: EditorView) => view.dom.querySelector('.cm-tooltip-autocomplete')
test('a slash typed before the lists have loaded opens its menu, unless the caret has moved on', async () => {
  setBlocks(() => Promise.resolve(() => [{ label: 'Table', run: () => undefined }]))
  const [stays, moves] = [noteView('‸'), noteView('‸')]
  for (const view of [stays, moves]) typed(view, '/')
  moves.dispatch({ selection: { anchor: 0 } })
  await vi.waitFor(() => expect(list(stays)).not.toBeNull())
  expect(list(moves)).toBeNull()
})
describe('a list that is open while more is typed', () => {
  const upTo = Array.from({ length: 80 }, (_, at) => at)
  const notes: PlacedIndex = {
    notes: ['Plan', 'Up to date', ...upTo.map((at) => `Note ${at}`)].map((name) => ({
      path: `${name}.md`,
      name,
      headings: name === 'Plan' ? upTo.map((at) => `Step ${at}`) : [],
      blocks: [],
      aliases: [],
    })),
    files: [],
    path: null,
    source: () => 'names',
    tags: ['work/date', ...upTo.map((at) => `tag${at}`)].map((tag) => ({ tag, notes: 1 })),
    read: () => Promise.resolve(null),
    searchBlocks: () => Promise.resolve([{ path: 'Plan.md', line: 0, text: 'the second half', id: 'half' }]),
  }
  async function open(marked: string, words: string) {
    const view = noteView(marked, { notes })
    typed(view, words)
    await vi.waitFor(() => expect(list(view)).not.toBeNull())
    await new Promise((resolve) => setTimeout(resolve, 80))
    return view
  }
  beforeEach(async () => {
    await loadCompletion()
    setSnippets({ date: 'today' })
    const picked = (view: EditorView) => view.dispatch(view.state.replaceSelection('picked'))
    setBlocks(() => Promise.resolve(() => ['Table', 'Task list'].map((label) => ({ label, run: picked }))))
  })
  test.each([
    ['‸', '[[No', 'te 77', '[[Note 77]]‸'],
    ['‸', '[[Plan#St', 'ep 77', '[[Plan#Step 77]]‸'],
    ['‸', '[[##St', 'ep 77', '[[Plan#Step 77]]‸'],
    ['See ‸', '#ta', 'g77', 'See #tag77‸'],
    ['---\ntags: ‸\n---\n', 'ta', 'g77', '---\ntags: tag77‸\n---\n'],
    ['‸', '/ta', 'sk', 'picked‸'],
    ['‸', ':ta', 'da', '🎉‸'],
    ['‸', '[[Up to', ' date', '[[Up to date]]‸'],
    ['See ‸', '#work', '/date', 'See #work/date‸'],
  ])('in %j, Enter right after %j and %j picks what was typed', async (marked, first, more, wanted) => {
    const view = await open(marked, first)
    for (const letter of more) typed(view, letter)
    press(view, 'Enter')
    expect(shown(view.state)).toBe(wanted)
  })
  test('closes at once when nothing is called that, and Enter is a new line again', async () => {
    const view = await open('See ‸', '#ta')
    typed(view, 'xi')
    expect(list(view)).toBeNull()
    press(view, 'Enter')
    expect(shown(view.state)).toBe('See #taxi\n‸')
  })
  test('keeps the row somebody went to for as long as it fits', async () => {
    const view = await open('See ‸', '#tag')
    for (let row = 0; row < 3; row++) press(view, 'ArrowDown')
    typed(view, '1')
    press(view, 'Enter')
    expect(shown(view.state)).toBe('See #tag11‸')
  })
  test('takes Enter and the arrows while it waits for a search, so neither changes the note', async () => {
    const view = await open('‸', '[[^^sec')
    typed(view, 'o')
    for (const key of ['Enter', 'ArrowUp', 'ArrowDown']) expect(press(view, key)).toBe(true)
    expect(shown(view.state)).toBe('[[^^seco‸')
  })
})
