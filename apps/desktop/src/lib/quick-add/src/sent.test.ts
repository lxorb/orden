import { afterEach, expect, test, vi } from 'vitest'
import { type Said, Windows } from '../../platform/src/api'
import { sent } from './sent'

afterEach(() => vi.useRealTimers())
test('a task nobody answered for is sent again under the same id, and only that task', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const milk = { title: 'Buy milk', labels: [] }
  const app = new Windows(() => new BroadcastChannel('orden:windows'))
  const asked: Said[] = []
  app.hear('quick-add', (said) => asked.push(said))
  const first = sent(milk, false)
  await vi.waitFor(() => expect(asked).toHaveLength(1))
  await vi.advanceTimersByTimeAsync(10_000)
  expect(await first).toBe(false)
  app.answers('quick-add', () => true)
  expect(await sent(milk, false)).toBe(true)
  expect(await sent({ ...milk, title: 'Buy eggs' }, false)).toBe(true)
  expect(await sent(milk, false)).toBe(true)
  const [lost, again, other, more] = asked.map((one) => one.id)
  expect(again).toBe(lost)
  expect(new Set([lost, other, more]).size).toBe(3)
})
