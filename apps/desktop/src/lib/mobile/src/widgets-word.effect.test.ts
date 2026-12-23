import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'
import { settleUp } from '../../parting/src/api'

const said = vi.hoisted(() => ({ seen: '', reads: 0 }))
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  telling: () => () => undefined,
}))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    tabs: [],
    notes: [],
    archive: new Set(),
    activeSpace: { name: 'Home' },
    spaces: [],
    protection: {
      get seen() {
        return said.seen
      },
    },
  },
}))
vi.mock('../../tasks-model/src/api', async (original) => ({
  ...(await original<typeof import('../../tasks-model/src/api')>()),
  listed: () => {
    said.reads++
    return { total: 0, tasks: [] }
  },
}))
const { watchWidgets } = await import('./widgets.svelte')
test('the phone going to the background reads the todos for the widget then, not after the wait', async () => {
  said.seen = 'seen'
  const stop = watchWidgets()
  flushSync()
  await vi.dynamicImportSettled()
  const before = said.reads
  settleUp()
  await vi.dynamicImportSettled()
  expect(said.reads).toBe(before + 1)
  stop()
})
