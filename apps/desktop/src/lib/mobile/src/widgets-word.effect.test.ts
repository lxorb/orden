import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'
import { idle } from '../../../../test/effects/settle'
import { settleUp } from '../../parting/src/api'

const said = vi.hoisted(() => {
  let speak: (word: string) => void = () => undefined
  const spoken = new Promise<string>((done) => (speak = done))
  return { word: '', spoken, speak: (word: string) => speak(word), seen: '', reads: 0 }
})
const pushed: string[] = []
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  frameWord: () => Promise.resolve(said.word),
  wordSaid: () => said.spoken,
  method: (name: string) =>
    name === 'widgets'
      ? (word: string) => {
          if (word) pushed.push(word)
        }
      : undefined,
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
test('rows handed over with no word are handed again once it is said', async () => {
  const stop = watchWidgets()
  flushSync()
  await idle(20)
  expect(pushed).toEqual([])
  said.word = 'word'
  said.speak('word')
  await vi.waitFor(() => expect(pushed).toEqual(['word']))
  stop()
})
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
