import { expect, test } from 'vitest'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { firstPass, type FreshDevice, freshDevice } from '../test/sim-device'

const THEIRS = 'We ship on Monday after the review.\n\n- milk\n- eggs\n'
const MINE = { less: 'We ship on Monday', more: `${THEIRS}more\n`, other: 'quite other\n', same: THEIRS, nothing: '' }
const plan = (one: FreshDevice) => one.disk.read(`${one.space().row.root}/Plan.md`)
test.each(Object.entries(MINE))(
  'a note written here before the first pass and one of its name on the account become one, with the words of both (%s)',
  async (_, mine) => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await freshDevice(account, 'here', { 'Plan.md': mine })
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    for (let round = 0; round < 2; round += 1) await here.engine.pass('sim')
    const texts = Object.values((await account.view()).texts)
    const [met = ''] = texts.filter((text) => text.startsWith(THEIRS))
    expect(met).toBe(mine.startsWith(THEIRS) ? mine : THEIRS)
    expect(await plan(here)).toBe(met)
    expect(texts.some((text) => text.includes(mine))).toBe(true)
  },
)
