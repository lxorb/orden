// @vitest-environment jsdom
import { expect, test, vi } from 'vitest'
import { noteView } from './notes'

const NOTES = [{ path: '/Other.md', name: 'Other', aliases: [], headings: [], blocks: [] }]
test.each([
  ['a formula', '$$\nv = 14\n$$\n\n‸', '.katex'],
  ['a query', '```query\nplan\n```\n\n‸', '.found'],
  ['a note shown in another', '![[Other]]\n\n‸', '.orden-embed-body p'],
])('%s that arrives while its note is out of sight is there when the note comes back', async (_, words, drawn) => {
  const view = noteView(words, {
    notes: {
      notes: NOTES,
      files: [],
      path: '/Note.md',
      source: () => 'names',
      read: () => Promise.resolve('Words'),
      query: () => Promise.resolve('<p class="found"></p>'),
    },
  })
  expect(view.dom.querySelector(drawn)).toBeNull()
  view.dom.remove()
  await vi.dynamicImportSettled()
  await vi.waitFor(() => expect(view.dom.querySelector(drawn)).not.toBeNull())
})
