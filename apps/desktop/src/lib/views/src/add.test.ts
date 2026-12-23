import { providePort, WriteRefused } from '@orden/contracts'
import { readBase, type Value } from '@orden/bases'
import { expect, test, vi } from 'vitest'
import { noteRow } from './fixture'

const theirs = { id: 'theirs', name: 'Theirs', root: '/theirs' }
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    spaces: [theirs],
    notes: [],
    activeSpace: theirs,
    freeNameOnDisk: (_dir: string, wanted: string) => Promise.resolve(wanted),
    loadTree: () => Promise.resolve(),
  },
}))
vi.mock('../../file-writes/src/api', () => ({
  writeNewNote: (path: string) => Promise.reject(new WriteRefused(path, 'read')),
}))
vi.mock('../../rows/src/api', () => ({ rows: {} }))
const { addNote } = await import('./add')
const { valuesAt } = await import('./columns')
test('a note added in a group carries the value of the group as the notes of the view hold it', () => {
  const options = 'properties:\n  note.size:\n    orden:\n      options: [1, 2]\nviews:\n  - type: kanban\n'
  const rows = [noteRow('a.md', 'size: 1\nsizes: [1]\ntags: [work]')]
  const at = (property: string, key: Value) => valuesAt(readBase(options), rows, [{ property, key }])
  expect(at('note.size', '2')).toEqual({ size: 2 })
  expect(at('note.tags', 'home')).toEqual({ tags: ['home'] })
  expect(at('note.sizes', '2')).toEqual({ sizes: [2] })
  expect(at('note.done', false)).toEqual({ done: false })
  expect(at('note.status', null)).toEqual({})
  expect(at('file.folder', 'Books')).toEqual({})
})
test('a note added in a tags group keeps the tag the base asks for beside the group’s', async () => {
  const { joinedProperties } = await import('./add')
  const place = { tags: ['project'], status: 'Open' }
  expect(joinedProperties(place, { tags: 'urgent' })).toEqual({
    tags: ['project', 'urgent'],
    status: 'Open',
  })
  expect(joinedProperties(place, {}, { tags: ['urgent'] })).toEqual({
    tags: ['project', 'urgent'],
    status: 'Open',
  })
  expect(joinedProperties(place, { tags: 'project' })).toEqual({
    tags: ['project'],
    status: 'Open',
  })
  expect(joinedProperties(place, { status: 'Doing' })).toEqual({
    tags: ['project'],
    status: 'Doing',
  })
})
test('a note added in a group of a link keeps the link', async () => {
  const { askedProperties } = await import('./add')
  const project = { kind: 'link' as const, target: 'Projects/X', display: 'X' }
  expect(askedProperties({ project, related: [project], due: { kind: 'date', iso: '2026-03-05' } })).toEqual({
    project: '[[Projects/X|X]]',
    related: ['[[Projects/X|X]]'],
    due: '2026-03-05',
  })
})
test('a note made from a template keeps the template’s own tags beside the group’s', async () => {
  const { withTemplate } = await import('./add')
  const words = '---\ntags: [project]\nstatus: Draft\n---\n\n# Plan\n'
  expect(withTemplate(words, { tags: ['urgent'], status: 'Open' })).toEqual({
    tags: ['project', 'urgent'],
    status: 'Open',
  })
  expect(withTemplate('tags: [project]\n', { tags: ['urgent'] })).toEqual({ tags: ['urgent'] })
  expect(withTemplate(words, { size: 3 })).toEqual({ size: 3 })
})
test('a note added to a base in a folder shared to be read is told so and nothing is made', async () => {
  const { SHARED_TO_READ } = await import('../../platform/src/api')
  const said: string[] = []
  const told = providePort('shell.notice', { say: (words: string) => said.push(words) })
  try {
    expect(await addNote(readBase('views:\n  - type: table\n    name: All\n'), 0, null, { title: 'Plan' })).toBeNull()
  } finally {
    told()
  }
  expect(said).toEqual([SHARED_TO_READ])
})
test('a note whose template is gone is not made, and the reader is told', async () => {
  const { NO_TEMPLATE } = await import('@orden/bases/agent')
  const said: string[] = []
  const told = providePort('shell.notice', { say: (words: string) => said.push(words) })
  expect(await addNote(readBase('orden: { template: "[[Gone]]" }'), 0, null, { title: 'Plan' })).toBeNull()
  told()
  expect(said).toEqual([NO_TEMPLATE])
})
