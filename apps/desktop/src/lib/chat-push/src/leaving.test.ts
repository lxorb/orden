import { expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  forget: [] as (() => void)[],
  cleared: [] as string[],
  phone: true,
}))
vi.mock('../../accounts/src/api', () => ({
  account: { forgetWithSession: (clear: () => void) => void world.forget.push(clear) },
}))
vi.mock('../../platform/src/api', () => ({
  frameWord: () => Promise.resolve('word'),
  method: (name: string) =>
    world.phone && name === 'pushClearAll' ? (said: string) => void world.cleared.push(said) : undefined,
}))
const { clearWhenLeaving } = await import('./api')

test('leaving the account clears the chat notifications on the phone, and asks nothing where there is none (lxorb/orden-issues#2194)', async () => {
  clearWhenLeaving()
  for (const one of world.forget) one()
  await vi.waitFor(() => expect(world.cleared).toEqual(['word']))
  world.phone = false
  for (const one of world.forget) one()
  expect(world.cleared).toEqual(['word'])
})
