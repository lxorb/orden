import { expect, test } from 'vitest'
import { headingRows, headingsOf, sectionOf } from '@orden/markdown/links'
import { scanRows } from '@orden/bases/scan'
import { scanNote } from '@orden/scan/note'
import { scanHeadings } from '../src/lib/documents/src/outline'
import { headingsIn } from '../src/lib/agent-docs/src/anchors'
import { headingOffsets } from '../src/lib/reading/src/places'

const note = `---
title: x
---

Intro
=====

- [ ] first

Plan for
the week
--------

- [ ] second

## Done ##

- [ ] third

text

---

- item
---

> quoted
lazy
===

\`\`\`
Code
===
\`\`\`
`
test('a heading underlined with = or - is a heading wherever headings are read', () => {
  const wanted = [
    { level: 1, text: 'Intro', line: 4 },
    { level: 2, text: 'Plan for the week', line: 9 },
    { level: 2, text: 'Done', line: 15 },
  ]
  const from = ['Intro', 'Plan for', '## Done'].map((words) => note.indexOf(words))
  const words = wanted.map((one) => one.text)
  expect(headingRows(note)).toEqual(wanted.map((one, at) => ({ ...one, from: from[at] })))
  expect(scanHeadings(note)).toEqual(wanted)
  expect(headingOffsets(note)).toEqual(from)
  expect([headingsOf(note), scanNote('Note.md', note).headings]).toEqual([words, words])
  expect(sectionOf(note, { heading: 'plan-for-the-week', block: null })).toBe(
    'Plan for\nthe week\n--------\n\n- [ ] second',
  )
  expect(headingsIn(note).map(({ level, title, line, path }) => [level, title, line, path])).toEqual(
    wanted.map(({ level, text, line }) => [level, text, line, level === 1 ? [] : ['Intro']]),
  )
  expect(scanRows(note).tasks.map((one) => one.section)).toEqual([
    ['Intro'],
    ['Intro', 'Plan for the week'],
    ['Intro', 'Done'],
  ])
})
