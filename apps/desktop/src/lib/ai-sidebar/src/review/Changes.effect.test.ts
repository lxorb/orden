import { flushSync } from 'svelte'
import { fromStore, writable } from 'svelte/store'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { sidebarParts } from '../../../ai-chat/src/api'
import { draw, press } from '../../test/stage.svelte'

const { workspace } = await import('../../../workspace/src/api')
const { unlocks } = await import('../../../protect/src/unlocked.svelte')
const Changes = (await import('./Changes.svelte')).default
const ROOT = '/space'
const NOTE = `${ROOT}/Diary.md`
const changed = (...ids: string[]) => [
  {
    agent: 'claude',
    path: NOTE,
    added: 1,
    removed: 0,
    changes: ids.map((id) => ({
      id,
      agent: 'claude',
      path: NOTE,
      at: 1,
      spots: [{ from: 0, to: 10, inserted: 'what nobody may read', removed: '' }],
      turn: null,
      added: 1,
      removed: 0,
    })),
  },
]
const REST = { files: [], thread: { space: 'space' }, open: true }
beforeEach(() => {
  workspace.changeSpaces(() => [{ id: 'space', name: 'Space', root: ROOT }])
  workspace.protection.set(ROOT, NOTE, 'password')
  unlocks.lockAll()
})
afterEach(() => {
  unlocks.lockAll()
  workspace.protection.set(ROOT, NOTE, null)
})
test('an agent change to a protected note shows none of its words while the note is shut', () => {
  const { target } = draw(Changes, { ...REST, notes: changed('one') })
  expect(target.textContent).toContain('Diary')
  expect(target.textContent).not.toContain('nobody')
  unlocks.unlock([{ root: ROOT, key: 'Diary.md', way: 'password' }])
  flushSync()
  expect(target.textContent).toContain('what nobody may read')
})
test('y and n answer the change that is lit though the agent made another above it', async () => {
  const { review } = await sidebarParts()
  const kept = vi.spyOn(review, 'keep').mockReturnValue(undefined)
  const notes = writable(changed('one', 'two'))
  const read = fromStore(notes)
  const { target } = draw(Changes, {
    ...REST,
    get notes() {
      return read.current
    },
  })
  const list = target.querySelector('.changes')
  press(list, 'j')
  notes.set(changed('new', 'one', 'two'))
  flushSync()
  press(list, 'y')
  expect(kept.mock.calls.map(([said]) => said.map((one) => one.id))).toEqual([['two']])
  notes.set(changed('new', 'one', 'three'))
  flushSync()
  press(list, 'y')
  expect(kept).toHaveBeenCalledTimes(1)
})
