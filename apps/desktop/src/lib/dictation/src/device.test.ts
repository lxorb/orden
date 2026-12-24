import { expect, test, vi } from 'vitest'

const listen = vi.hoisted(() => vi.fn(() => true))
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  frameWord: () => Promise.resolve(''),
  method: (name: string) => (name === 'listen' ? listen : undefined),
}))
const { recognise } = await import('./device')
test('a microphone the activity was not asked for with a word is not listening', async () => {
  const to = { heard: vi.fn(), level: vi.fn(), ended: vi.fn() }
  await expect(recognise(to)).rejects.toThrow('That microphone could not be opened.')
  expect(listen).not.toHaveBeenCalled()
})
