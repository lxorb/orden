import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { settingsFollower } from '../src/lib/app-support'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
const settled = () => vi.runAllTimersAsync()
function world(token: string | null) {
  const heard = new Map<string, () => void>()
  const on = (type: string, run: () => void) => {
    heard.set(type, run)
    return () => void heard.delete(type)
  }
  const state = { archived: ['a'], asked: 0, reading: 0, most: 0, got: [] as { archived: string[] }[] }
  const follow = settingsFollower(
    () => token,
    async () => {
      state.asked += 1
      state.most = Math.max(state.most, ++state.reading)
      await new Promise((done) => setTimeout(done, 5))
      state.reading -= 1
      return { archived: state.archived }
    },
    (remote) => void state.got.push(remote),
  )
  const off = follow.hear({ on, opened: (run: () => void) => on('opened', run) })
  return { state, follow, off, say: (type: string) => heard.get(type)?.() }
}
test('settings another device changed are read when the hub says so and when it opens again, until let go', async () => {
  const { state, say, off } = world('token')
  for (const [type, archived] of [
    ['settings', ['b']],
    ['opened', []],
  ] as const) {
    state.archived = [...archived]
    say(type)
    await settled()
    expect(state.got.at(-1)).toEqual({ archived })
  }
  off()
  say('settings')
  await settled()
  expect(state.asked).toBe(2)
})
test('a burst is read once more after the reading on its way, never two at a time', async () => {
  const { state, say } = world('token')
  say('settings')
  state.archived = ['late']
  say('settings')
  say('settings')
  await settled()
  expect([state.asked, state.most, state.got.at(-1)]).toEqual([2, 1, { archived: ['late'] }])
})
test('nobody signed in asks for nothing', async () => {
  const { state, say, follow } = world(null)
  say('settings')
  follow.take()
  await settled()
  expect(state.asked).toBe(0)
})
