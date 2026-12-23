import type { Entry } from '@orden/contracts'
import { expect, test } from 'vitest'
import { linkedFiles } from '../src/lib/tree/src/api'
import { carriedRows, carry } from '../src/lib/ui-kit/src/api'

const entry = (path: string, children?: Entry[]): Entry => ({
  name: path.split('/').pop() ?? path,
  path,
  is_dir: children !== undefined,
  modified: 0,
  created: 0,
  children: children ?? [],
})
const tree = entry('/s', [
  entry('/s/A', [entry('/s/A/A.md'), entry('/s/A/B.md')]),
  entry('/s/Trips', [entry('/s/Trips/Rome.md')]),
  entry('/s/paper.pdf'),
])
test('rows dropped on a note link the files themselves, a folder by the note it is or will be drawn as', () => {
  expect(linkedFiles(tree, '/s', ['/s/A/B.md', '/s/paper.pdf', '/s/A', '/s/Trips', '/elsewhere/x.md'])).toEqual([
    'A/B.md',
    'paper.pdf',
    'A/A.md',
    'Trips/Trips.md',
  ])
})
test('a drag over a note carries the rows the list said, though a page may not read them yet, and no other drag does', () => {
  const types: string[] = []
  const transfer = { types, effectAllowed: 'none', setData: (type: string) => void types.push(type), getData: () => '' }
  carry(transfer as unknown as DataTransfer, ['/s/A', '/s/paper.pdf'])
  expect(carriedRows(transfer as unknown as DataTransfer)).toEqual(['/s/A', '/s/paper.pdf'])
  expect(carriedRows({ types: ['Files'] } as unknown as DataTransfer)).toEqual([])
})
