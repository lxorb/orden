import { expect, test } from 'vitest'
import { documentTitle, renderMarkdown } from '@orden/markdown'
import { headingRows } from '@orden/markdown/links'
import { sectionOf } from '@orden/markdown/sections'
import { scanRows } from '@orden/bases/scan'
import { scanNote } from '@orden/scan/note'
import { scanHeadings } from '../src/lib/documents/src/outline'
import { headingsIn } from '../src/lib/agent-docs/src/anchors'

test('only a hash makes a heading, on the page and wherever headings are read', () => {
  const note = 'Intro\n=====\n\nPlan for\nthe week\n---\n\n- [ ] first\n\n# Done ##\n\n- [ ] second\n'
  expect(renderMarkdown(note).match(/<h\d.*?<\/h\d>/g)).toEqual(['<h1>Done</h1>'])
  const done = { level: 1, text: 'Done', line: 9 }
  expect(headingRows(note)).toEqual([{ ...done, from: note.indexOf('# Done') }])
  expect(scanHeadings(note)).toEqual([done])
  expect([documentTitle(note), ...scanNote('Note.md', note).headings]).toEqual(['Done', 'Done'])
  expect(sectionOf(note, { heading: 'Intro', block: null })).toBeNull()
  expect(headingsIn(note).map(({ line, path }) => [line, path])).toEqual([[9, []]])
  expect(scanRows(note).tasks.map((one) => one.section)).toEqual([[], ['Done']])
})
