import { expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  handed: '',
  ticked: [] as [string, boolean, string | null | undefined][],
  kept: true,
  logged: [] as string[],
}))
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  onTheActivity: () => true,
  frameWord: () => Promise.resolve('word'),
  answer: () => undefined,
  method: (name: string) => ({ handed: () => world.handed })[name],
  log: (_level: string, said: string) => void world.logged.push(said),
}))
vi.mock('../../tasks-model/src/api', async (original) => ({
  ...(await original<typeof import('../../tasks-model/src/api')>()),
  tickTask: (id: string, done: boolean, seen?: string | null) => {
    world.ticked.push([id, done, seen])
    return Promise.resolve(world.kept)
  },
}))
const { startHanded } = await import('./api')
test.each([
  ['the date its row showed', { tick: 't1', tickOccurrence: '2026-11-15' }, '2026-11-15'],
  ['no date, for a repeating row that shows none', { tick: 't1', tickOccurrence: '' }, null],
  ['nothing, for a row drawn before rows carried their date', { tick: 't1' }, undefined],
])('a Today box ticks its todo naming %s', async (_, handed, seen) => {
  world.ticked = []
  world.handed = JSON.stringify(handed)
  const stop = startHanded()
  await vi.waitFor(() => expect(world.ticked).toEqual([['t1', true, seen]]))
  stop()
})
test('a Today box tick the todos refuse is written to the log', async () => {
  world.ticked = []
  world.kept = false
  world.handed = JSON.stringify({ tick: 't1', tickOccurrence: '2026-11-15' })
  const stop = startHanded()
  await vi.waitFor(() => expect(world.logged.some((one) => one.includes('the todo t1 was not ticked'))).toBe(true))
  stop()
})
