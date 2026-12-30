import { describe, expect, test } from 'vitest'
import { Clock, ReferenceAccount } from '@orden/sync-core/sim'
import { freshDevice } from '../test/sim-device'
import { through } from '../test/test-world'

const NOTES = 600
const AT_A_TIME = 6
const notes = (count: number) =>
  Array.from({ length: count }, (_, at) => ({
    id: `m${String(at)}`,
    name: `m${String(at)}.md`,
    text: `words ${String(at)}\n`,
  }))
const answering = (count: number, pulls: (ids: string[]) => string[]) => {
  const account = new ReferenceAccount(new Clock(), notes(count))
  return freshDevice(account, 'whole', {}, (route, body) => {
    if (route !== 'pull') return undefined
    const { docs } = body as { docs: { id: string }[] }
    const said = new Set(pulls(docs.map(({ id }) => id)))
    return through(account, 'whole').ask('pull', { docs: docs.filter(({ id }) => said.has(id)), part: true }, 'sim')
  })
}
describe('a pass is finished only when the account has nothing more for it (lxorb/orden-issues#3412)', () => {
  test('brings every note, however few the account gives at a time, and lets go of each once it is kept', async () => {
    let most = 0
    const here = await answering(NOTES, (ids) => {
      most = Math.max(most, here.engine.core.docs.size)
      return ids.slice(0, AT_A_TIME)
    })
    expect(await here.engine.pass('sim')).toMatchObject({ finished: true, pulled: NOTES })
    expect(here.disk.files.size).toBe(NOTES)
    expect(most).toBeLessThanOrEqual(AT_A_TIME)
  })
  test('is broken off, not finished, while a note is not answered for; the others come, and the next pass brings it', async () => {
    let silent = true
    const here = await answering(30, (ids) => ids.filter((id) => !silent || id !== 'm7').slice(0, AT_A_TIME))
    expect(await here.engine.pass('sim')).toMatchObject({ finished: false, pulled: 29 })
    expect(here.space().news).toBe(true)
    silent = false
    expect(await here.engine.pass('sim')).toMatchObject({ finished: true, pulled: 1 })
    expect(here.disk.files.size).toBe(30)
  })
  test('is not finished at any pass while the account is mute, tells nobody of it, and brings all at the first pass it answers again', async () => {
    let mute = true
    const here = await answering(200, (ids) => (mute ? [] : ids))
    const told: string[] = []
    here.engine.on('unsynced', ({ name }) => void told.push(name))
    for (let round = 0; round < 5; round += 1) {
      here.routes.length = 0
      expect(await here.engine.pass('sim')).toMatchObject({ reached: true, finished: false, pulled: 0 })
      expect(here.routes.filter((route) => route === 'pull')).toHaveLength(1)
    }
    mute = false
    expect(await here.engine.pass('sim')).toMatchObject({ finished: true, pulled: 200 })
    expect(here.disk.files.size).toBe(200)
    expect(told).toEqual([])
  })
  test('is not finished at any pass while one note is mute, however often it is asked for', async () => {
    const here = await answering(30, (ids) => ids.filter((id) => id !== 'm7'))
    for (let round = 0; round < 5; round += 1) expect(await here.engine.pass('sim')).toMatchObject({ finished: false })
    expect(here.disk.files.size).toBe(29)
  })
  test('ends, not finished, when the account names a new epoch at every answer', async () => {
    const here = await freshDevice(new ReferenceAccount(new Clock(), notes(3)), 'epochs', {}, (route, body) => {
      if (route !== 'pull') return undefined
      const { docs } = body as { docs: { id: string; epoch: number }[] }
      return { docs: docs.map(({ id, epoch }) => ({ id, epoch: epoch + 1, epochBase: '' })) }
    })
    expect(await here.engine.pass('sim')).toMatchObject({ finished: false })
    expect(here.routes.filter((route) => route === 'pull')).toHaveLength(2)
  })
  test('goes on after the connection broke in the middle, with what had come kept', async () => {
    let answers = 3
    const here = await answering(30, (ids) => {
      answers -= 1
      if (answers < 0) throw new TypeError('Failed to fetch')
      return ids.slice(0, AT_A_TIME)
    })
    await expect(here.engine.pass('sim')).rejects.toThrow('Failed to fetch')
    expect(here.disk.files.size).toBe(3 * AT_A_TIME)
    answers = Infinity
    expect(await here.engine.pass('sim')).toMatchObject({ finished: true, pulled: 30 - 3 * AT_A_TIME })
    expect(here.disk.files.size).toBe(30)
  })
  test('is not finished while the account leaves an act unanswered, and does not ask on and on', async () => {
    const account = new ReferenceAccount(new Clock(), notes(1))
    const here = await freshDevice(account, 'mute', {}, (route) =>
      route === 'ops' ? { results: [], cursor: 0 } : undefined,
    )
    await here.engine.pass('sim')
    await here.engine.removed('/fresh/mute/m0.md')
    here.routes.length = 0
    expect(await here.engine.pass('sim')).toMatchObject({ finished: false })
    expect(here.routes.filter((route) => route === 'ops')).toHaveLength(1)
  })
  test('is not finished by a feed that has more and does not move', async () => {
    const account = new ReferenceAccount(new Clock(), notes(3))
    const here = await freshDevice(account, 'stuck', {}, (route) =>
      route === 'feed' ? { items: [], cursor: 0, more: true } : undefined,
    )
    expect(await here.engine.pass('sim')).toMatchObject({ finished: false })
    expect(here.space().news).toBe(true)
  })
})
