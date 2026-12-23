import { expect, test } from 'vitest'
import { HOUR } from './days'
import { hoursShown } from './lanes'

const DAY = 24 * HOUR
test('the hours a day is drawn across are the working day at least, and reach out to whatever happened outside it', () => {
  expect(hoursShown(0, DAY, [])).toEqual([8 * HOUR, 18 * HOUR])
  expect(hoursShown(0, DAY, [6.5 * HOUR, 21.2 * HOUR])).toEqual([6 * HOUR, 22 * HOUR])
  expect(hoursShown(0, DAY, [-HOUR, 30 * HOUR])).toEqual([8 * HOUR, 18 * HOUR])
  expect(hoursShown(0, DAY, [23.5 * HOUR])).toEqual([8 * HOUR, DAY])
})
