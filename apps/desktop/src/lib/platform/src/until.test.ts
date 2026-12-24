import { expect, test } from 'vitest'
import { until } from './api'

test('a wait where no effect runs is refused at once, not sat out', async () => {
  await expect(until(() => false)).rejects.toThrow('without effects')
})
