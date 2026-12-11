import { expect, test } from 'vitest'
import { explain, held } from '../../../scripts/ratchet'

test('no module loses its audit, and no new module comes unaudited', async () => {
  expect(explain('unaudited', await held('unaudited'))).toBe('')
})
