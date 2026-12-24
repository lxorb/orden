import { expect, test } from 'vitest'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { freshDevice, restarted } from '../test/sim-device'
import { firstPass } from './migrate'
import { doingKey } from './records'
import { put } from './store'

const PLAN = 'n1'
test.each(['write', 'remove'] as const)(
  'a %s of a file that power was lost in leaves the file to its note, and what is typed there next reaches the account',
  async (t) => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const here = await freshDevice(account, 'here')
    const words = (await account.view()).texts[PLAN] ?? ''
    expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
    await here.engine.pass('sim')
    const at = `${here.space().row.root}/Plan.md`
    const entry = here.engine.core.entry(PLAN)
    if (!entry) throw new Error('no such note')
    const hash = await here.world.digest(words)
    await here.disk.typed(at, words)
    await here.engine.core.commit()
    await here.store.open().write([
      put('meta', {
        key: doingKey('sim', PLAN),
        value: JSON.stringify(t === 'write' ? { t, to: 'Plan.md', hash } : { t, from: 'Plan.md' }),
      }),
      put('entries', { ...entry, local_path: '' }),
    ])
    const engine = await restarted(here, here.engine)
    await engine.pass('sim')
    expect(engine.core.entry(PLAN)?.local_path).toBe('Plan.md')
    await here.disk.typed(at, `${words}typed\n`)
    await engine.foreign(at)
    await engine.pass('sim')
    expect((await account.view()).texts[PLAN]).toBe(`${words}typed\n`)
  },
)
