import { flushSync, mount, unmount } from 'svelte'
import { fromStore, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { sidebarParts } from '../../../ai-chat/src/api'

const { workspace } = await import('../../../workspace/src/api')
const { unlocks } = await import('../../../protect/src/unlocked.svelte')
const Changes = (await import('./Changes.svelte')).default
const ROOT = '/space'
const NOTE = `${ROOT}/Diary.md`
const LOCK = { root: ROOT, key: 'Diary.md', way: 'password' as const }
const change = {
  id: 'one',
  agent: 'claude',
  path: NOTE,
  at: 1,
  spots: [{ from: 0, to: 10, inserted: 'what nobody may read', removed: '' }],
  turn: null,
  added: 1,
  removed: 0,
}
beforeEach(() => {
  workspace.changeSpaces(() => [{ id: 'space', name: 'Space', root: ROOT }])
  workspace.protection.set(ROOT, NOTE, 'password')
  unlocks.lockAll()
})
afterEach(() => {
  unlocks.lockAll()
  workspace.protection.set(ROOT, NOTE, null)
})
describe('an agent change to a protected note', () => {
  test('shows none of its words while the note is shut', () => {
    const target = document.createElement('div')
    document.body.append(target)
    const shown = mount(Changes, {
      target,
      props: {
        notes: [{ path: NOTE, agent: 'claude', changes: [change], added: 1, removed: 0 }],
        files: [],
        thread: { space: 'space' } as never,
        open: true,
      },
      intro: false,
    })
    flushSync()
    expect(target.textContent).toContain('Diary')
    expect(target.textContent).not.toContain('nobody')
    unlocks.unlock([LOCK])
    flushSync()
    expect(target.textContent).toContain('what nobody may read')
    void unmount(shown)
    target.remove()
  })
})
test('y and n answer the change that is lit though the agent made another above it', async () => {
  const note = (...ids: string[]) => [
    { agent: 'claude', path: NOTE, added: 1, removed: 0, changes: ids.map((id) => ({ ...change, id })) },
  ]
  const store = writable(note('one', 'two'))
  const read = fromStore(store)
  const { review } = await sidebarParts()
  const kept = vi.spyOn(review, 'keep').mockReturnValue(undefined)
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(Changes, {
    target,
    props: {
      get notes() {
        return read.current
      },
      files: [],
      thread: { space: 'space' } as never,
      open: true,
    },
  })
  flushSync()
  const press = (key: string) => {
    target.querySelector('.changes')?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    flushSync()
  }
  press('j')
  store.set(note('new', 'one', 'two'))
  flushSync()
  press('y')
  expect(kept.mock.calls.map(([said]) => said.map((one) => one.id))).toEqual([['two']])
  store.set(note('new', 'one', 'three'))
  flushSync()
  press('y')
  expect(kept).toHaveBeenCalledTimes(1)
  kept.mockRestore()
  void unmount(shown)
  target.remove()
})
