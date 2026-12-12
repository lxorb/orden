import { expect, test, vi } from 'vitest'

test('loading the workspace sets the one write gate, so no write of a window that holds spaces runs before it', async () => {
  vi.resetModules()
  const contracts = await import('@orden/contracts')
  expect(contracts.portProvided('writes.gate')).toBe(false)
  await import('./api')
  expect(contracts.portProvided('writes.gate')).toBe(true)
})
