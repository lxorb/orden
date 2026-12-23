// @vitest-environment jsdom
import { beforeAll, expect, test } from 'vitest'
import { turns } from '../test/notes'
import { loadFind, selectSelectionMatches } from './find'
import { ordenBindings, selectWord, unclaimedKeymap } from './keymap'

beforeAll(loadFind)
turns(selectWord, [
  ['one t‸wo three', 'one «two» three'],
  ['o‸ne t‸wo three', '«one» «two» three'],
  ['«one» two one two', '«one» two «one» two'],
  ['«one two» three', 'one «two» three'],
  ['«one»two three', '«onetwo» three'],
])
turns(selectSelectionMatches, [['«one» two one two one', '«one» two «one» two «one»']])
test('the library is left no key of its own to fire underneath these', () => {
  const ours = ordenBindings.map((binding) => binding.key)
  expect(ours).toEqual(expect.arrayContaining(['Mod-Alt-Shift-ArrowUp', 'Mod-Alt-Shift-ArrowDown']))
  const left = [...ours, ...unclaimedKeymap.map((binding) => binding.key)]
  for (const key of ['Mod-d', 'Mod-Shift-l', 'Mod-Alt-ArrowUp', 'Mod-Alt-ArrowDown']) expect(left).not.toContain(key)
})
