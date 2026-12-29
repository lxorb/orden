import { expect, test } from 'vitest'
import { CONTENT_LEAST, LIST_LEAST, sideShown } from '../src/api'

test('at every width a list beside its content leaves the content its least, and else opens over it (lxorb/orden-issues#3388)', () => {
  for (let room = 0; room <= 1600; room++)
    for (const wanted of [null, 180, 240, 700]) {
      const { beside, shown } = sideShown(room, { wanted, kept: true, over: false })
      expect([room, shown]).toEqual([room, room >= CONTENT_LEAST + LIST_LEAST])
      expect(shown).toBe(beside !== null)
      expect(sideShown(room, { wanted, kept: false, over: true }).shown).toBe(!shown)
      if (beside === null) continue
      expect(room - beside).toBeGreaterThanOrEqual(CONTENT_LEAST)
      expect(beside).toBeGreaterThanOrEqual(LIST_LEAST)
    }
})
