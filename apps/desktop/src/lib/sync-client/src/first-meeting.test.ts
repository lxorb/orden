import { expect, test } from 'vitest'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { feedThrough, type FreshDevice, freshDevice } from '../test/sim-device'
import { firstPass } from './migrate'

const THEIRS = 'We ship on Monday after the review.\n\n- milk\n- eggs\n'
const MINE = { less: 'We ship on Monday', more: `${THEIRS}more\n`, other: 'quite other\n', same: THEIRS, nothing: '' }
const plan = (one: FreshDevice) => one.disk.read(`${one.space().row.root}/Plan.md`)
const cases = Object.entries(MINE).flatMap(([how, mine]) => [
  { how, mine, lazy: false, on: 'computer' },
  { how, mine, lazy: true, on: 'browser' },
])
test.each(cases)(
  'a note written on a $on before its first pass and one of its name on the account become one, with the words of both ($how)',
  async ({ mine, lazy }) => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const there = await freshDevice(account, 'there')
    const here = await freshDevice(account, 'here', { 'Plan.md': mine }, (route, body) =>
      lazy && route === 'feed'
        ? feedThrough(account, 'here', body).then((page) => Object.assign(page as object, { index: true }))
        : undefined,
    )
    Object.assign(here.world, { lazy })
    for (const one of [there, here]) expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
    for (const one of [here, there, here, there]) await one.engine.pass('sim')
    const texts = Object.values((await account.view()).texts)
    expect(await plan(here)).toBe(mine.includes(THEIRS) ? mine : THEIRS)
    expect(await plan(there)).toBe(await plan(here))
    expect(texts.some((text) => text.includes(mine))).toBe(true)
  },
)
