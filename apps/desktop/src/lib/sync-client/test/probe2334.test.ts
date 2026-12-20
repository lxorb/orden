import { describe, expect, test } from 'vitest'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { appendFileSync } from 'node:fs'
import { firstPass } from '../src/migrate'
import { type FreshDevice, freshDevice } from './sim-device'

const say = (...what: unknown[]) =>
  appendFileSync(
    process.env.PROBE_OUT ?? '/tmp/claude-1000/-home-nib/7fffc81f-d15d-4099-acba-ff3d332a87b2/scratchpad/2334r3-probe-out.log',
    `${what.map((one) => JSON.stringify(one)).join(' ')}\n`,
  )
async function pair() {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  const there = await freshDevice(account, 'there')
  expect(await firstPass(there.engine.core, there.space(), null)).toBe(true)
  await there.engine.pass('sim')
  const here = await freshDevice(account, 'here')
  expect(await firstPass(here.engine.core, here.space(), null)).toBe(true)
  for (let at = 0; at < 3; at += 1) await here.engine.pass('sim')
  const writeThere = async (words: string) => {
    const path = `${there.space().row.root}/Plan.md`
    await there.disk.typed(path, `${(await there.disk.read(path)) ?? ''}${words}`)
    await there.engine.foreign(path)
    await there.engine.pass('sim')
  }
  return { account, there, here, writeThere }
}
async function settle(device: FreshDevice) {
  for (let round = 0; round < 8; round += 1) await device.engine.pass('sim')
}
const at = (device: FreshDevice) => `${device.space().row.root}/Plan.md`
describe('probe 2334 round 3', () => {
  test.each([false, true])('(fold) two writes, the second at each later read; slowed writes %s', async (slowed) => {
    const lost: number[] = []
    for (let second = 1; second <= 10; second += 1) {
      const { account, here, writeThere } = await pair()
      await writeThere('\nmk11 there\n')
      const path = at(here)
      let looks = 0
      let armed = true
      const marks: string[] = []
      const look = here.disk.look.bind(here.disk)
      const write = here.disk.write.bind(here.disk)
      here.disk.write = async (one, text, was) => {
        if (slowed) await Promise.resolve()
        return write(one, text, was)
      }
      here.disk.look = async (one) => {
        if (armed && one === path) {
          looks += 1
          const n = looks
          if (n === 1 || n === 1 + second) {
            marks.push(`mk${String(n)}w here`)
            await here.disk.typed(path, `${(await here.disk.read(path)) ?? ''}\nmk${String(n)}w here\n`)
            void here.engine.foreign(path)
          }
        }
        return look(one)
      }
      await here.engine.pass('sim')
      await settle(here)
      armed = false
      await here.engine.foreign(path)
      await settle(here)
      const disk = (await here.disk.read(path)) ?? ''
      const words = (await account.view()).texts.n1 ?? ''
      const ok = disk === words && [...marks, 'mk11 there'].every((one) => disk.includes(one))
      if (!ok && looks >= 1 + second) lost.push(second)
      say('FOLD', slowed, second, 'looks', looks, 'ok', ok, 'disk', disk)
    }
    say('FOLD slowed', slowed, 'lost at', lost)
  })
  test('(cas) a write between the projection read and its write is refused and folded in', async () => {
    const { account, here, writeThere } = await pair()
    await writeThere('\nmk22 there\n')
    const path = at(here)
    const write = here.disk.write.bind(here.disk)
    let fired = false
    here.disk.write = async (one, text, was) => {
      if (!fired && one === path) {
        fired = true
        await here.disk.typed(path, `${(await here.disk.read(path)) ?? ''}\nmk33w here\n`)
      }
      return write(one, text, was)
    }
    await here.engine.pass('sim')
    await here.engine.foreign(path)
    await settle(here)
    const disk = (await here.disk.read(path)) ?? ''
    const words = (await account.view()).texts.n1 ?? ''
    say('CAS fired', fired, 'ok', disk === words && disk.includes('mk33w') && disk.includes('mk22'), 'disk', disk)
  })
  async function held(answer: 'mine' | 'theirs', act: 'none' | 'cut' | 'thereAgain', point: number) {
    const { account, here, writeThere } = await pair()
    const first = (await here.disk.read(at(here))) ?? ''
    await writeThere('\nmk11 there\n')
    const local = `${first}\nmine para\n`
    await here.disk.typed(at(here), local)
    const row = { id: 'n1', remote: new Uint8Array(), remote_sv: new Uint8Array(), device: null, at: 1000 }
    await here.engine.core.commit(here.engine.core.holdChanges({ row, against: { t: 'file', base: first, local } }))
    await here.engine.pass('sim')
    const state = { points: 0, acted: false }
    const path = at(here)
    const look = here.disk.look.bind(here.disk)
    here.disk.look = async (one) => {
      if (act !== 'none' && !state.acted && one === path && state.points++ === point) {
        state.acted = true
        if (act === 'cut') await here.disk.typed(path, ((await here.disk.read(path)) ?? '').replace('- milk\n', ''))
        else await writeThere('\nmk12 there again\n')
      }
      return look(one)
    }
    await here.engine.held.answer('n1', answer)
    await settle(here)
    await here.engine.foreign(path)
    await settle(here)
    const disk = (await here.disk.read(path)) ?? ''
    const words = (await account.view()).texts.n1 ?? ''
    return { acted: state.acted, disk, words, same: disk === words, held: here.engine.core.held.has('n1') }
  }
  test.each([
    ['theirs', 'none'],
    ['mine', 'none'],
    ['theirs', 'cut'],
    ['mine', 'thereAgain'],
  ] as const)('(held) answered %s, meanwhile %s', async (answer, act) => {
    for (let point = 0; point < 6; point += 1) {
      const met = await held(answer, act, point)
      say('HELD', answer, act, point, 'acted', met.acted, 'same', met.same, 'held', met.held, 'disk', met.disk)
      if (act === 'none' || !met.acted) break
    }
  })
})
