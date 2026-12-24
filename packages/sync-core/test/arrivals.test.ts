import { expect, test } from 'vitest'
import { applyOp, contentChanged, type TreeEntry, type TreeState, treeState } from '../src/tree'
import type { Op } from '../src/wire'

type Part<T> = T extends Op ? Omit<T, 'op' | 'seen'> : never
type Deed = readonly (Part<Op> | { wrote: string })[]
const entry = (id: string, kind: TreeEntry['kind'], parent: string | null, name = id): Omit<TreeEntry, 'seq'> => ({
  ...{ id, kind, parent, name, deleted: false, docSeq: 0 },
})
const START = [
  entry('F', 'folder', null),
  entry('G', 'folder', null),
  entry('n', 'note', 'F', 'n.md'),
  entry('m', 'note', 'F', 'm.md'),
  entry('paper', 'file', 'F', 'x.pdf'),
  entry('marks', 'file', 'F', 'x.pdf.highlights.json'),
  entry('other paper', 'file', 'F', 'y.pdf'),
]
const MADE = START.length
const DEEDS: Record<string, Deed> = {
  'write n': [{ wrote: 'n' }],
  'write m': [{ wrote: 'm' }],
  'replace the PDF': [{ wrote: 'paper' }],
  'highlight in the PDF': [{ wrote: 'marks' }],
  'rename n': [{ t: 'rename', id: 'n', name: 'k.md' }],
  'move n to G': [{ t: 'move', id: 'n', parent: 'G' }],
  'move the PDF to G': [
    { t: 'move', id: 'paper', parent: 'G' },
    { t: 'move', id: 'marks', parent: 'G' },
  ],
  'move F to G': [{ t: 'move', id: 'F', parent: 'G' }],
  'highlight first in the other PDF': [
    { t: 'create', id: 'first', kind: 'file', parent: 'F', name: 'y.pdf.highlights.json' },
  ],
  'delete the other PDF': [{ t: 'delete', id: 'other paper' }],
  'make a note in F': [{ t: 'create', id: 'new', kind: 'note', parent: 'F', name: 'new.md' }],
  'make a note in G': [{ t: 'create', id: 'other', kind: 'note', parent: 'G', name: 'new.md' }],
  'delete n': [{ t: 'delete', id: 'n' }],
  'delete the PDF': [
    { t: 'delete', id: 'paper' },
    { t: 'delete', id: 'marks' },
  ],
  'delete F': [{ t: 'delete', id: 'F' }],
  'write n and delete F': [{ wrote: 'n' }, { t: 'delete', id: 'F' }],
  'delete G': [{ t: 'delete', id: 'G' }],
}
function arrived(order: readonly string[]): TreeState {
  const state = treeState(
    START.map((one, at) => ({ ...one, seq: at + 1 })),
    MADE,
  )
  for (const deed of order) {
    for (const [at, one] of (DEEDS[deed] ?? []).entries()) {
      if ('wrote' in one) contentChanged(state, one.wrote, deed)
      else applyOp(state, { ...one, op: `${deed} ${String(at)}`, seen: MADE }, { role: 'owner', device: deed })
    }
  }
  return state
}
const left = (state: TreeState) =>
  [...state.entries.values()]
    .flatMap((one) => (one.deleted || one.kind === 'folder' ? [] : [`${one.id} in ${String(one.parent)}`]))
    .sort()
const ordersOf = (all: readonly string[]): string[][] =>
  all.length < 2
    ? [[...all]]
    : all.flatMap((one) => ordersOf(all.filter((x) => x !== one)).map((rest) => [one, ...rest]))
test('what three devices did unaware of one another leaves the same, whichever arrives first, and highlights only beside their PDF', () => {
  const names = Object.keys(DEEDS)
  const wrong: string[] = []
  for (const [a, one] of names.entries()) {
    for (const [b, two] of names.slice(a + 1).entries()) {
      for (const three of names.slice(a + b + 2)) {
        const ends = new Map<string, string>()
        for (const order of ordersOf([one, two, three])) {
          const state = arrived(order)
          const [paper, marks] = [state.entries.get('paper'), state.entries.get('marks')]
          const alone = state.entries.get('first')?.deleted === false && state.entries.get('other paper')?.deleted
          const apart = paper?.deleted !== marks?.deleted || paper?.parent !== marks?.parent
          if (alone || apart) wrong.push(`apart: ${order.join(' > ')}`)
          ends.set(left(state).join(), order.join(' > '))
        }
        if (ends.size > 1) wrong.push([...ends].map(([end, order]) => `${order}: ${end}`).join('\n'))
      }
    }
  }
  expect(wrong).toEqual([])
})
