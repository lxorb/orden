import { expect, test } from 'vitest'
import { type Dice, seeded } from '../../../../test/dice'
import { settingMerged } from './settings'

const NAMES = ['a', 'b', 'c', 'd', 'e']
const some = (dice: Dice) => NAMES.filter(() => dice.below(2))
const drawn = (dice: Dice) => Object.fromEntries(some(dice).map((name) => [name, dice.pick(['x', 'y'])]))
test('a list or a map changed on two devices takes every change of both, item by item', () => {
  const dice = seeded(1)
  for (let round = 0; round < 1000; round += 1) {
    const [base, mine, theirs] = [some(dice), some(dice).reverse(), some(dice)]
    const kept = NAMES.filter((one) => (base.includes(one) === mine.includes(one) ? theirs : mine).includes(one))
    const list = settingMerged('archivedSpaces', base, mine, theirs) as string[]
    expect([...list].sort(), JSON.stringify([base, mine, theirs])).toEqual(kept)
    const [was, now, other] = [drawn(dice), drawn(dice), drawn(dice)]
    const both = NAMES.map((one) => [one, (was[one] === now[one] ? other : now)[one]] as const)
    expect(settingMerged('shortcuts', was, now, other), JSON.stringify([was, now, other])).toEqual(
      Object.fromEntries(both.filter(([, value]) => value !== undefined)),
    )
  }
})
test.each<[string, Parameters<typeof settingMerged>, unknown]>([
  ['the order of a list nobody else touched', ['archivedSpaces', ['a', 'b'], ['b', 'a'], ['a', 'b']], ['b', 'a']],
  ['no hidden kinds as an empty list', ['hiddenKinds', null, ['canvas'], ['pdf']], ['pdf', 'canvas']],
  ['the default this device went back to', ['archivedSpaces', ['a'], null, ['a', 'b']], null],
  ['a list never heard as an empty one', ['archivedSpaces', undefined, ['c'], ['b']], ['b', 'c']],
  ['this device’s plain value', ['preset', 'orden', 'vscode', 'notion'], 'vscode'],
])('a merge keeps %s', (_what, given, merged) => {
  expect(settingMerged(...given)).toEqual(merged)
})
