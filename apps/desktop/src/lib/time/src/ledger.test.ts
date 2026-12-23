import { describe, expect, test } from 'vitest'
import { FakeTimeServer, memoryDisk, OLD_SERVER } from './fake-server'
import { exchange, type TimeServer } from './exchange'
import { changedFrom, entered, heard, isWaiting, Ledger, type Row, type Value } from './ledger'
import { activityOf, spanOf } from './records'

const row = (value: Value, base?: Value, id = 'a'): Row => changedFrom(base, { kind: 'span', id, value, at: 0 })
async function traded(disk: ReturnType<typeof memoryDisk>, server: TimeServer) {
  const ledger = new Ledger()
  ledger.take(await disk.rows())
  await exchange(
    disk,
    server,
    (most) => ledger.pending(most),
    (rows) => ledger.take(rows),
  )
}
describe('the ledger of time records', () => {
  test('shows a change before the disk has it, and what the disk holds once it refused', () => {
    const held = (note: string) => entered({ kind: 'span', id: 'a', value: { note }, seq: 1, at: 0 })
    const ledger = new Ledger()
    ledger.take([held('held')])
    const change = ledger.write('span', 'a', null, 0)
    expect(ledger.live('span')).toEqual([])
    ledger.take([held('heard')])
    expect(ledger.live('span')).toEqual([])
    ledger.answered([change])
    expect(ledger.get('span', 'a')?.value).toEqual({ note: 'heard' })
  })
})
describe('trading time records with the account', () => {
  test('in any order of what the windows of one disk and another device do, and whatever message is lost, the disk ends with what the account has, and a field changed here is lost only to a change of that field elsewhere', async () => {
    const FIELDS = ['note', 'place'] as const
    for (let seed = 1; seed <= 3000; seed += 1) {
      let state = seed
      const any = (below: number) => (state = (state * 48_271) % 2_147_483_647) % below
      const most = 1 + (seed % 2)
      const old = seed % 5 === 0
      const server = new FakeTimeServer()
      const disk = memoryDisk('one')
      const seen: Record<string, string[]> = {}
      const newest: Record<string, string> = {}
      const wrote = () => {
        for (const { id, value } of server.entries.values())
          for (const field of FIELDS) {
            const all = (seen[`${id} ${field}`] ??= [])
            const now = String(value?.[field])
            if (all.at(-1) !== now) all.push(now)
          }
      }
      const pushed = async (changes: Parameters<FakeTimeServer['push']>[0]) => {
        const lost = any(8)
        if (lost === 0) throw new Error('the request was lost')
        const answer = await server.push(old ? changes.map(({ kind, id, value }) => ({ kind, id, value })) : changes)
        wrote()
        if (lost === 1) throw new Error('the answer was lost')
        return answer
      }
      let onDisk: Row[] = []
      const waiting: (() => void)[] = []
      const turn = () => new Promise<void>((go) => waiting.push(go))
      const slowly =
        <Given extends unknown[], Answer>(run: (...given: Given) => Promise<Answer>) =>
        async (...given: Given) => {
          await turn()
          const answer = await run(...given)
          await turn()
          return answer
        }
      const slowDisk = {
        put: slowly((...given: Parameters<typeof disk.put>) => disk.put(...given)),
        cursor: slowly(() => disk.cursor()),
      }
      const slowServer = { pull: slowly((since: number) => server.pull(since)), push: slowly(pushed) }
      const trade = () =>
        exchange(
          slowDisk,
          slowServer,
          () => onDisk.filter(isWaiting),
          () => undefined,
        )
      let failed: unknown = null
      let windows = 0
      let written = 0
      for (let step = 0; step < 120; step += 1) {
        const doing = any(12)
        const id = any(2) ? 'a' : 'b'
        const field = any(2) ? 'note' : 'place'
        const change = (where: string) => ({ [field]: `${where} ${(written += 1)}` })
        if (doing === 0) {
          const now = onDisk.find((one) => one.id === id)?.value ?? null
          const next = change('here')
          newest[`${id} ${field}`] = String(next[field])
          await disk.put([row({ ...now, ...next }, now, id)])
        } else if (doing === 1) {
          const value = { ...server.entries.get(`span:${id}`)?.value, ...change('there') }
          await server.push([{ kind: 'span', id, value }])
          wrote()
        } else if (doing === 2 && windows < most) {
          windows += 1
          void trade()
            .catch((error: unknown) => {
              if (!String(error).includes('was lost')) failed = error
            })
            .finally(() => (windows -= 1))
        } else waiting.splice(any(4) ? -1 : any(waiting.length || 1), 1)[0]?.()
        onDisk = await disk.rows()
      }
      while (windows) {
        waiting.shift()?.()
        onDisk = await disk.rows()
      }
      expect(failed).toBeNull()
      await traded(disk, server)
      wrote()
      const held = (await disk.rows()).map((one) => [one.id, one.value, one.seq, one.own]).sort()
      const kept = [...server.entries.values()].map((one) => [one.id, one.value, one.seq, null]).sort()
      expect(held, `seed ${seed}`).toEqual(kept)
      if (old) continue
      for (const [at, value] of Object.entries(newest)) {
        const all = seen[at] ?? []
        if (!all.at(-1)?.startsWith('there')) expect(all.at(-1), `seed ${seed}`).toBe(value)
        if (most === 1) expect(all, `seed ${seed}`).toEqual([...new Set(all)])
      }
    }
  })
  const V = { note: 'v', place: 'p', start: 1, end: 5 }
  test.each<[string, Value, Value, Value]>([
    ['another field of it', { ...V, note: 'mine' }, { ...V, place: 'theirs' }, { ...V, note: 'mine', place: 'theirs' }],
    ['the same field', { ...V, note: 'mine' }, { ...V, note: 'theirs' }, { ...V, note: 'mine' }],
    ['its other end', { ...V, start: 4 }, { ...V, note: 'theirs', end: 3 }, { ...V, note: 'theirs', start: 4 }],
    ['it away', { ...V, note: 'mine' }, null, { ...V, note: 'mine' }],
    ['a field of what is deleted here', null, { ...V, note: 'theirs' }, null],
  ])(
    'a change refused because another device changed %s is made again on what stands',
    async (_, mine, theirs, ends) => {
      const server = new FakeTimeServer()
      const disk = memoryDisk('one')
      const put = (value: Value) => server.push([{ kind: 'span', id: 'a', value }])
      await put(V)
      await traded(disk, server)
      await disk.put([row(mine, V)])
      const push = server.push.bind(server)
      const refusedOnce: unknown[] = []
      server.push = async (changes) => {
        if (!refusedOnce.length) await push([{ kind: 'span', id: 'a', value: theirs }])
        const answer = await push(changes)
        refusedOnce.push(...answer.entries)
        return answer
      }
      await traded(disk, server)
      expect(refusedOnce).toHaveLength(1)
      expect(server.entries.get('span:a')?.value).toEqual(ends)
      expect((await disk.rows()).map((one) => [one.value, one.own])).toEqual([[ends, null]])
    },
  )
  test('a record deleted here is deleted in the account where the disk does not say what it was made on, as v0.23.4 left it', async () => {
    const server = new FakeTimeServer()
    const disk = memoryDisk('one')
    await server.push([{ kind: 'span', id: 'a', value: V }])
    await disk.put([row(null)])
    await traded(disk, server)
    expect([server.entries.get('span:a')?.value, (await disk.rows())[0]]).toMatchObject([
      null,
      { value: null, own: null },
    ])
  })
  test('a change taken back while its answer was lost is taken back in the account too', async () => {
    const server = new FakeTimeServer()
    const disk = memoryDisk('one')
    await server.push([{ kind: 'span', id: 'a', value: V }])
    await traded(disk, server)
    await disk.put([row({ ...V, note: 'typo' }, V)])
    const push = server.push.bind(server)
    server.push = async (changes) => {
      await push(changes)
      throw new Error('the answer was lost')
    }
    await expect(traded(disk, server)).rejects.toThrow('was lost')
    server.push = push
    await disk.put([row(V, { ...V, note: 'typo' })])
    await traded(disk, server)
    expect(server.entries.get('span:a')?.value).toEqual(V)
  })
  test('a record made here and deleted elsewhere stays deleted though the answer to it was lost', async () => {
    const server = new FakeTimeServer()
    const disk = memoryDisk('one')
    await disk.put([row(V)])
    const push = server.push.bind(server)
    server.push = async (changes) => {
      await push([...changes, { kind: 'span', id: 'a', value: null }])
      throw new Error('the answer was lost')
    }
    await expect(traded(disk, server)).rejects.toThrow('was lost')
    server.push = push
    await traded(disk, server)
    expect([server.entries.get('span:a')?.value, (await disk.rows())[0]?.value]).toEqual([null, null])
  })
  test('a change to an account that was set back to an older state is sent once each time, not over and over', async () => {
    const server = new FakeTimeServer()
    const disk = memoryDisk('one')
    await disk.put([entered({ kind: 'span', id: 'a', value: V, seq: 300, at: 0 })], heard, { since: 0, cursor: 300 })
    await disk.put([row({ ...V, note: 'mine' }, V)])
    await traded(disk, server)
    expect(server.pushes).toBe(1)
    expect(server.entries.get('span:a')?.value).toEqual({ ...V, note: 'mine' })
  })
  test('keeps everything on the device when the account has no time records yet', async () => {
    const disk = memoryDisk('old')
    await disk.put([row(V)])
    await traded(disk, OLD_SERVER)
    expect(await disk.rows()).toEqual([row(V)])
  })
})
describe('reading a time record', () => {
  test('a span with no end is running, and one ending before it starts is nothing', () => {
    expect(spanOf('a', { start: 10 })?.end).toBeNull()
    expect(spanOf('a', { start: 10, end: 5 })).toBeNull()
    expect(spanOf('a', { start: 'soon' })).toBeNull()
  })
  test('a span keeps its tags once each, and a source it does not know is a manual one', () => {
    const span = spanOf('a', { start: 1, tags: ['x', 'x', ' y ', 3], source: 'magic' })
    expect(span?.tags).toEqual(['x', 'y'])
    expect(span?.source).toBe('manual')
  })
  test('an activity has a name, and a tint only from the theme’s own', () => {
    expect(activityOf('a', { name: '  ' })).toBeNull()
    expect(activityOf('a', { name: 'Uni', tint: 'teal' })?.tint).toBe('teal')
    expect(activityOf('a', { name: 'Uni', tint: '#fff' })?.tint).toBeNull()
  })
})
