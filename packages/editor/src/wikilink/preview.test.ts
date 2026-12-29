import { EditorState } from '@codemirror/state'
import { parseWikilink } from '@orden/markdown/links'
import { describe, expect, test, vi } from 'vitest'
import { imageResolver } from '../images'
import { type PlacedIndex, noteIndexExtension } from './notes'
import { fillFrom, renderNote } from './preview'

const EMPTY: PlacedIndex = {
  notes: [],
  files: [],
  path: null,
  source: () => 'names',
  read: () => Promise.resolve(null),
}
function state(index: Partial<PlacedIndex> = {}): EditorState {
  return EditorState.create({
    extensions: [noteIndexExtension({ ...EMPTY, ...index }), imageResolver.of((src) => `asset://${src}`)],
  })
}
const NOTE = '```ts\nlet x = 1\n```\n'
describe('a note the editor shows rather than edits', () => {
  test('is rendered by the app, and by nothing here', async () => {
    const asked: { source: string; path: string | null }[] = []
    const html = await renderNote(
      NOTE,
      'ideas/Plan.md',
      state({
        render: (source, path) => {
          asked.push({ source, path })
          return Promise.resolve('<p>the reading view said so</p>')
        },
      }),
    )
    expect(html).toBe('<p>the reading view said so</p>')
    expect(asked).toEqual([{ source: NOTE, path: 'ideas/Plan.md' }])
  })
  test('is rendered against its own path, not the note in the pane', async () => {
    const asked: (string | null)[] = []
    await renderNote(
      NOTE,
      'ideas/Plan.md',
      state({
        path: 'Today.md',
        source: () => 'names',
        render: (_source, path) => {
          asked.push(path)
          return Promise.resolve('')
        },
      }),
    )
    expect(asked).toEqual(['ideas/Plan.md'])
  })
  test('falls back to a plain render only where no app answers', async () => {
    const html = await renderNote('# One\n\n![a](one.png)\n', 'Today.md', state())
    expect(html).toContain('<h1>One</h1>')
    expect(html).toContain('src="asset://one.png"')
  })
  test('shows the HTML in a note as characters where no app answers', async () => {
    const html = await renderNote('<u>u</u>\n', 'Today.md', state())
    expect(html).toContain('&lt;u&gt;')
  })
})
describe('a card with a note in it', () => {
  const link = { ...parseWikilink('Plan')!, kind: 'wikilink' as const, from: 0, to: 4 }
  async function filled(gone: 'reading' | 'drawing' | null, source: string | null | Error): Promise<string[]> {
    const said: string[] = []
    let current = true
    const step = <Value>(name: typeof gone, value: Value): Promise<Value> => {
      if (gone === name) current = false
      return Promise.resolve(value)
    }
    const read = async () => {
      const words = await step('reading', source)
      if (words instanceof Error) throw words
      return words
    }
    const index = state({ read, render: (words) => step('drawing', `<p>${words}</p>`) })
    let asked = false
    fillFrom(index, 'Plan.md', link, {
      most: 3,
      current: () => {
        asked = !current
        return current
      },
      shown: (html) => said.push(html),
      missing: (words) => said.push(words),
    })
    await vi.waitFor(() => expect(asked || said.length > 0).toBe(true))
    return said
  }
  test('shows its first words, or says that there is no note', async () => {
    expect(await filled(null, 'words')).toEqual(['<p>wor</p>'])
    expect(await filled(null, null)).toEqual(['Note not found'])
    expect(await filled(null, new Error('no disk'))).toEqual(['Note not found'])
  })
  test('is left alone by what comes after it is gone', async () => {
    expect(await filled('drawing', 'words')).toEqual([])
    expect(await filled('reading', null)).toEqual([])
    expect(await filled('reading', new Error('no disk'))).toEqual([])
  })
})
