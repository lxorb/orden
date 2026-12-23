import { afterAll, expect, test, vi } from 'vitest'
import { keepsWords, owes } from '../../parting/src/api'
import { reload } from './reload'

afterAll(() => vi.unstubAllGlobals())
test('the page reloads only once the words typed are kept', async () => {
  const steps: string[] = []
  owes('last', () => keepsWords(Promise.resolve(true).finally(() => steps.push('kept'))))
  vi.stubGlobal('location', { reload: () => steps.push('reloaded') })
  await reload()
  expect(steps).toEqual(['kept', 'reloaded'])
})
