import { describe, expect, test } from 'vitest'
import { Clock, ReferenceAccount } from '@orden/sync-core/sim'
import { freshDevice } from '../test/sim-device'
import { bytesOf, through } from '../test/test-world'

const NOTES = 600
const AT_A_TIME = 6
const notes = (count: number) =>
  Array.from({ length: count }, (_, at) => ({
    id: `m${String(at)}`,
    name: `m${String(at)}.md`,
    text: `words ${String(at)}\n`,
  }))
const answering = (count: number, pulls: (ids: string[]) => string[], blobs?: Parameters<typeof freshDevice>[4]) => {
  const account = new ReferenceAccount(new Clock(), notes(count))
  return freshDevice(
    account,
    'whole',
    {},
    (route, body) => {
      if (route !== 'pull') return undefined
      const { docs } = body as { docs: { id: string }[] }
      const said = new Set(pulls(docs.map(({ id }) => id)))
      return through(account, 'whole').ask('pull', { docs: docs.filter(({ id }) => said.has(id)), part: true }, 'sim')
    },
    blobs,
  )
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
      expect(here.routes.filter((route) => route === 'pull')).toHaveLength(3)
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
    here.routes.length = 0
    await here.engine.pass('sim')
    expect(here.routes.filter((route) => route === 'pull')).toHaveLength(1)
  })
  test('goes on through empty answers as long as others bring something between them', async () => {
    let answers = 0
    const here = await answering(60, (ids) => ((answers += 1) % 3 ? [] : ids.slice(0, AT_A_TIME)))
    expect(await here.engine.pass('sim')).toMatchObject({ finished: false, pulled: 54 })
  })
  test('comes to every silent note in turn, also when only the first few of a batch are ever tried', async () => {
    const here = await answering(212, (ids) => ids.slice(0, AT_A_TIME).filter((id) => id === 'm100'))
    for (let round = 0; round < 13; round += 1) await here.engine.pass('sim')
    expect([...here.disk.files.keys()]).toEqual(['/fresh/whole/m100.md'])
  })
  test('sends what was written after an answer that brought nothing, too', async () => {
    let answers = 0
    const here = await answering(300, () => {
      answers += 1
      if (answers === 1) {
        void here.disk.mkdir('/fresh/whole/Meanwhile').then(() => here.engine.created('/fresh/whole/Meanwhile', true))
      }
      return []
    })
    here.engine.core.firstDone('sim')
    await here.engine.pass('sim')
    const { routes } = here
    expect(routes.slice(0, routes.indexOf('ops')).filter((route) => route === 'pull').length).toBeLessThanOrEqual(2)
    expect(routes).toContain('ops')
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
  test.each([
    [12, 0, 2],
    [12, 100, 2],
    [250, 0, 16],
    [250, 100, 16],
  ])(
    'is not held up when the rooms of %i notes from m%i on hang: all others come within %i passes, and none of them is ever called mute',
    async (count, from, most) => {
      const hangs = new Set(
        notes(from + count)
          .slice(from)
          .map(({ id }) => id),
      )
      let slandered = 0
      const here = await answering(600, (ids) => {
        const free = Array.from({ length: 6 }, () => 0)
        for (const id of here.engine.core.stuck) if (!hangs.has(id)) slandered += 1
        return ids.filter((id) => {
          const at = free.indexOf(Math.min(...free))
          if (free[at]! >= 25) return false
          free[at]! += hangs.has(id) ? 15 : 0.1
          return !hangs.has(id)
        })
      })
      let passes = 0
      while (here.disk.files.size < 600 - count && passes < 100) {
        expect(await here.engine.pass('sim')).toMatchObject({ finished: false })
        passes += 1
      }
      expect(passes).toBeLessThanOrEqual(most)
      expect(slandered).toBe(0)
      hangs.clear()
      expect(await here.engine.pass('sim')).toMatchObject({ finished: true, pulled: count })
    },
  )
  test('gives up soon when the account falls silent in the middle, and asks on where it was at the next pass', async () => {
    let answers = 0
    const seen = new Set<string>()
    const here = await answering(600, (ids) => {
      answers += 1
      if (answers > 1) for (const id of ids) seen.add(id)
      return answers > 1 ? [] : ids
    })
    expect(await here.engine.pass('sim')).toMatchObject({ finished: false, pulled: 200 })
    expect(answers).toBe(4)
    expect(here.engine.core.stuck.size).toBeLessThanOrEqual(12)
    for (let round = 0; round < 2; round += 1) await here.engine.pass('sim')
    expect(seen.size).toBe(400)
  })
  test('sends what was written meanwhile between two answers, a new note and a second change too', async () => {
    let answers = 0
    const here = await answering(300, (ids) => {
      answers += 1
      if (answers === 3)
        void Promise.all([writes('m0.md', 'words 0, and mine\n'), writes('New.md', 'made meanwhile\n')])
      if (answers === 12) void writes('m0.md', 'words 0, and mine again\n')
      return ids.slice(0, 10)
    })
    const writes = async (name: string, words: string) => {
      const path = `/fresh/whole/${name}`
      const made = !here.disk.files.has(path)
      await here.disk.typed(path, words)
      await (made ? here.engine.created(path, false, words) : here.engine.foreign(path))
    }
    here.engine.core.firstDone('sim')
    expect(await here.engine.pass('sim')).toMatchObject({ finished: true })
    expect(here.disk.files.size).toBe(301)
    const { routes } = here
    const pulls = (upTo: number) => routes.slice(0, upTo).filter((route) => route === 'pull').length
    expect(pulls(routes.indexOf('push'))).toBeLessThanOrEqual(5)
    expect(pulls(routes.lastIndexOf('push'))).toBeGreaterThanOrEqual(12)
    expect(pulls(routes.lastIndexOf('push'))).toBeLessThanOrEqual(15)
    expect(pulls(routes.length)).toBeGreaterThanOrEqual(30)
    expect(here.space().outbox).toHaveLength(0)
  })
  test('asks once in a pass for a file the account does not answer for, however often it goes round', async () => {
    let [downs, answers] = [0, 0]
    const here = await answering(
      60,
      (ids) => {
        answers += 1
        if (answers % 2) void makes(`/fresh/whole/F${String(answers)}`)
        return ids.slice(0, 10)
      },
      (disk) => ({
        ...bytesOf(disk),
        hash: () => Promise.resolve('h'),
        down: () => Promise.resolve(++downs > 1 ? new Uint8Array([1]) : null),
      }),
    )
    const makes = async (path: string) => {
      await here.disk.mkdir(path)
      await here.engine.created(path, true)
    }
    const file = { kind: 'file', parent: null, deleted: false, mtime: null, size: null, local_path: '' } as const
    here.space().add({ ...file, id: 'p', space_id: 'sim', name: 'p.png', seq: 1, file_key: 'h', written_hash: null })
    here.engine.core.firstDone('sim')
    expect(await here.engine.pass('sim')).toMatchObject({ finished: false, pulled: 60 })
    expect(here.routes.filter((route) => route === 'ops').length).toBeGreaterThan(1)
    expect(downs).toBe(1)
    expect(await here.engine.pass('sim')).toMatchObject({ finished: true })
    expect(here.disk.bytes.has('/fresh/whole/p.png')).toBe(true)
  })
  test('is not finished while a picture is not given, or given with other bytes, and does not call it a change of one’s own (lxorb/orden-issues#3416)', async () => {
    let gives: Uint8Array | null = null
    let downs = 0
    const right = new Uint8Array([1])
    const here = await answering(
      1,
      (ids) => ids,
      (disk) => ({
        ...bytesOf(disk),
        hash: (bytes) => Promise.resolve(String(bytes[0])),
        up: () => Promise.resolve(null),
        down: () => {
          downs += 1
          return Promise.resolve(gives)
        },
      }),
    )
    const told: string[] = []
    here.engine.on('unsynced', ({ name }) => void told.push(name))
    const file = { kind: 'file', parent: null, deleted: false, mtime: null, size: null, local_path: '' } as const
    here.space().add({ ...file, id: 'p', space_id: 'sim', name: 'p.png', seq: 1, file_key: '1', written_hash: null })
    here.engine.core.firstDone('sim')
    let now = here.world.now()
    here.world.now = () => now
    const passes = async (count: number) => {
      downs = 0
      for (let round = 0; round < count; round += 1) {
        now += 30_000
        expect(await here.engine.pass('sim')).toMatchObject({ reached: true, finished: false })
      }
      return downs
    }
    expect(await passes(10)).toBeLessThanOrEqual(3)
    gives = new Uint8Array([2])
    expect(await passes(20)).toBeLessThanOrEqual(2)
    now += 1_000
    expect(await here.engine.pass('sim')).toMatchObject({ finished: false, resting: true })
    expect(here.space().news).toBe(false)
    expect(told).toEqual([])
    gives = right
    now += 3_600_000
    expect(await here.engine.pass('sim')).toMatchObject({ finished: true })
    expect(here.disk.bytes.get('/fresh/whole/p.png')).toEqual(right)
    expect(told).toEqual([])
    await here.disk.writeBytes('/fresh/whole/mine.png', new Uint8Array([3]))
    await here.engine.created('/fresh/whole/mine.png', false)
    await passes(2)
    expect(told).toEqual(['mine.png'])
    now += 1_000
    expect(await here.engine.pass('sim')).toMatchObject({ finished: true })
  })
  test('reads what it hears of meanwhile between two answers that bring nothing', async () => {
    let empty = 0
    const here = await answering(100, (ids) => {
      const said = ids.filter((id) => Number(id.slice(1)) >= 40)
      if (said.length) return said
      empty += 1
      if (empty === 2) here.space().news = true
      return []
    })
    expect(await here.engine.pass('sim')).toMatchObject({ finished: false, pulled: 60 })
    const { routes } = here
    expect(routes.slice(routes.indexOf('pull')).filter((route) => route === 'feed')).toHaveLength(1)
    expect(empty).toBe(5)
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
