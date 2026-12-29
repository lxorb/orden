// @vitest-environment jsdom
import { CompletionContext } from '@codemirror/autocomplete'
import { afterEach, expect, test, vi } from 'vitest'
import { createEditor, type EditorOptions } from './editor'
import { peopleCompletions } from './people'
import type { PlacedIndex } from './wikilink/notes'

const face = () => document.createElement('i')
const offered = () => [
  { id: 'm1', name: 'Mira Okafor', face },
  { id: 'm2', name: 'Mira Okafor', face },
  { id: 'j1', name: 'Jon', face },
]
const show = vi.fn()
const notes = (ids?: string[]): PlacedIndex => ({
  notes: [],
  files: [],
  path: null,
  source: () => 'names',
  read: () => Promise.resolve(null),
  ...(ids && { people: { ids, offered, show } }),
})
const made = (doc: string, ids?: string[], more: Partial<EditorOptions> = {}) =>
  createEditor({ parent: document.body, doc, selection: 'end', notes: notes(ids), ...more })
const ALL = ['m1', 'm2', 'j1']
afterEach(() => {
  document.body.replaceChildren()
  show.mockClear()
})
const rows = (written: string, ids?: string[]) => {
  const at = written.indexOf('§')
  const view = made(written.replace('§', ''), ids)
  return peopleCompletions(new CompletionContext(view.state, at, false))
}
test('an @ offers the people of the space, and a picked one is written as a link to them', async () => {
  const view = made('Ask @mi', ALL)
  const found = await peopleCompletions(new CompletionContext(view.state, 7, false))
  expect(found?.options.map((one) => one.label)).toEqual(['Mira Okafor', 'Mira Okafor', 'Jon'])
  const [, second] = found?.options ?? []
  if (typeof second?.apply === 'function') second.apply(view, second, found?.from ?? 0, 7)
  expect(view.state.doc.toString()).toBe('Ask [@Mira Okafor](orden://person/m2) ')
})
test.each([
  ['mail@§'],
  ['me@mi§'],
  ['1@mi§'],
  ['a_@mi§'],
  ['[@mi§](x)'],
  ['`@mi§`'],
  ['```\n@mi§\n```'],
  ['https://x.dev/@mi§'],
  ['@ mi§'],
])('nobody is offered in %j', (doc) => expect(rows(doc, ALL)).toBeNull())
test('a space of one person offers nobody', () => expect(rows('@§')).toBeNull())
test('a name is pressed while its person is in the space, and is only words after that', () => {
  const doc = '[@Mira Okafor](orden://person/m1) and [@Old Friend](orden://person/gone) came'
  const view = made(doc, ALL)
  expect(view.contentDOM.textContent).toBe('@Mira Okafor and @Old Friend came')
  const names = view.contentDOM.querySelectorAll('.mention')
  expect([...names].map((one) => one.textContent)).toEqual(['@Mira Okafor'])
  names[0]?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
  expect(show).toHaveBeenCalledExactlyOnceWith('m1', names[0])
  expect(view.contentDOM.querySelector('.orden-link')).toBeNull()
})
