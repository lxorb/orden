import { disk, machine } from '../machine'
import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { root, watch } from './runes.svelte'

vi.mock('../../src/lib/platform/src/tauri', (original) => machine(original))
const { workspace } = await import('../../src/lib/workspace/src/api')
const { viewport } = await import('../../src/lib/ui-kit/src/viewport.svelte')
const open = () => workspace.tabs.map((tab) => tab.shown)
beforeEach(() => {
  disk.reset()
  disk.files.set('/space/One.md', '# One').set('/space/Two.md', '# Two')
  workspace.changeSpaces(() => [{ id: 's', name: 'space', root: '/space' }])
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  workspace.closed.stack = []
  workspace.panes.collapse()
  viewport.device = 'desktop'
})
afterEach(() => {
  workspace.tabs = []
  viewport.device = 'desktop'
})
test('a window that becomes a phone comes down to one pane with every tab, and settles', async () => {
  await workspace.open('/space/One.md')
  await workspace.open('/space/Two.md')
  workspace.split('row')
  expect(workspace.panes.count).toBe(2)
  let runs = 0
  const stop = root(() => {
    watch(() => {
      runs++
      workspace.onePane()
    })
  })
  flushSync()
  expect(runs).toBe(1)
  expect(workspace.panes.count).toBe(2)
  const kept = workspace.active?.shown
  const every = open()
  viewport.device = 'phone'
  flushSync()
  expect(workspace.panes.count).toBe(1)
  expect(open()).toEqual(every)
  expect(workspace.active?.shown).toBe(kept)
  expect(runs).toBe(3)
  stop()
})
