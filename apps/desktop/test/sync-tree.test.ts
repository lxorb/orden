import '../src/lib/sync-ports'
import { type Entry, needPort } from '@orden/contracts'
import { expect, test } from 'vitest'
import { workspace } from '../src/lib/workspace/src/api'

const folder = (path: string, children: Entry[] = []): Entry => ({
  name: path.slice(path.lastIndexOf('/') + 1),
  path,
  is_dir: true,
  modified: 0,
  created: 0,
  children,
})
test('sync is told of the folder pictures are kept in, which no list shows', () => {
  workspace.changeSpaces(() => [{ id: 's', name: 'Shots', root: '/s' }])
  workspace.activeSpaceId = 's'
  workspace.tree = folder('/s', [folder('/s/assets')])
  expect(workspace.tree.children).toEqual([])
  expect(needPort('sync.workspace').tree?.children.map((one) => one.path)).toEqual(['/s/assets'])
})
