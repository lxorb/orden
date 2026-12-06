import { flushSync } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({ sent: 0, hung: false, asked: 0 }))
vi.mock('../../platform/src/tauri', async (original) => ({
  ...(await original<typeof import('../../platform/src/tauri')>()),
  invoke: (name: string) => Promise.resolve(name === 'crash_hang_ended' ? world.hung : undefined),
}))
vi.mock('../../surfaces/src/api', async (original) => ({
  ...(await original<typeof import('../../surfaces/src/api')>()),
  crashAsk: {
    ask: () => {
      world.asked++
      return Promise.resolve()
    },
  },
}))
vi.mock('@tauri-apps/api/event', () => ({
  listen: () => Promise.resolve(() => undefined),
}))
vi.mock('./send', () => ({
  nativeSending: () => ({}),
  sendWaiting: () => {
    world.sent++
    return Promise.resolve('done')
  },
}))
const { watchForCrashes } = await import('./watch.svelte')
const { crashReports } = await import('./choice.svelte')
let stop: (() => void) | null = null
const started = async () => {
  await new Promise((done) => setTimeout(done, 0))
  flushSync()
}
beforeEach(() => {
  localStorage.clear()
  world.sent = 0
  world.hung = false
  world.asked = 0
})
afterEach(() => {
  stop?.()
  stop = null
})
test('nothing waiting is sent before the first-launch question is answered', async () => {
  crashReports.ask()
  stop = watchForCrashes(true)
  await started()
  expect(world.sent).toBe(0)
  crashReports.answer(true)
  flushSync()
  expect(world.sent).toBe(1)
})
test('once it is answered, waiting reports go at start', async () => {
  localStorage.setItem('orden:crash-reports-told', 'true')
  stop = watchForCrashes(true)
  await started()
  expect(world.sent).toBe(1)
  expect(world.asked).toBe(0)
})
test('after a hang the app was ended in, the question comes back and nothing goes until it is answered', async () => {
  localStorage.setItem('orden:crash-reports-told', 'true')
  world.hung = true
  stop = watchForCrashes(true)
  await started()
  expect(world.asked).toBe(1)
  expect(crashReports.asking).toBe(true)
  expect(crashReports.hung).toBe(true)
  expect(world.sent).toBe(0)
  crashReports.answer(true)
  flushSync()
  expect(crashReports.hung).toBe(false)
  expect(world.sent).toBe(1)
})
test.each([
  [true, false],
  [false, true],
])('reports turned off in another window while watched (%s) are on: %s', (watching, on) => {
  localStorage.setItem('orden:crash-reports-told', 'true')
  crashReports.set(true)
  stop = watchForCrashes(true)
  flushSync()
  if (!watching) {
    stop()
    stop = null
  }
  localStorage.setItem('orden:crash-reports', 'false')
  window.dispatchEvent(new StorageEvent('storage', { key: 'orden:crash-reports' }))
  expect(crashReports.on).toBe(on)
})
