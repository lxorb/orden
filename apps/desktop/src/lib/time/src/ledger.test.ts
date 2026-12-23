import { describe, expect, test } from 'vitest'
import { FakeTimeServer, memoryDisk, OLD_SERVER } from './fake-server'
import { exchange } from './exchange'
import { type Key, Ledger, type Row } from './ledger'
import { activityOf, spanOf } from './records'

const row = (id: string, note: string, dirty = 1): Row => ({ kind: 'span', id, value: { note }, dirty, at: 0 })
describe('the ledger of time records', () => {
  test('shows a change before the disk has it, and what the disk holds once it refused', () => {
    const ledger = new Ledger()
    ledger.take([row('a', 'held', 0)])
    const change = ledger.write('span', 'a', null, 0)
    expect(ledger.live('span')).toEqual([])
    ledger.take([row('a', 'heard', 0)])
    expect(ledger.live('span')).toEqual([])
    ledger.answered([change])
    expect(ledger.get('span', 'a')?.value).toEqual({ note: 'heard' })
  })
})
describe('trading time records with the account', () => {
  test('in any order of what two windows of one disk and another device do, the disk ends with what the account has', async () => {
    const KEYS: Key[] = [
      { kind: 'span', id: 'a' },
      { kind: 'span', id: 'b' },
    ]
    for (let seed = 1; seed <= 3000; seed += 1) {
      let state = seed
      const any = (below: number) => (state = (state * 48_271) % 2_147_483_647) % below
      const server = new FakeTimeServer()
      const disk = memoryDisk('one')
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
        rows: slowly((only?: readonly Key[]) => disk.rows(only)),
        put: slowly((...given: Parameters<typeof disk.put>) => disk.put(...given)),
        cursor: slowly(() => disk.cursor()),
      }
      const slowServer = {
        pull: slowly((since: number) => server.pull(since)),
        push: slowly((changes: Parameters<FakeTimeServer['push']>[0]) => server.push(changes)),
      }
      const trade = () =>
        exchange(
          slowDisk,
          slowServer,
          () => KEYS,
          () => undefined,
        )
      let windows = 0
      let written = 0
      for (let step = 0; step < 120; step += 1) {
        const doing = any(12)
        const id = any(2) ? 'a' : 'b'
        if (doing === 0) await disk.put([row(id, `here ${(written += 1)}`)])
        else if (doing === 1) await server.push([{ kind: 'span', id, value: { note: `there ${(written += 1)}` } }])
        else if (doing === 2 && windows < 2) {
          windows += 1
          void trade().finally(() => (windows -= 1))
        } else waiting.splice(any(4) ? -1 : any(waiting.length || 1), 1)[0]?.()
        for (let tick = 0; tick < 10; tick += 1) await Promise.resolve()
      }
      while (windows) {
        waiting.shift()?.()
        await Promise.resolve()
      }
      await exchange(
        disk,
        server,
        () => KEYS,
        () => undefined,
      )
      const held = (await disk.rows()).map((one) => [one.id, one.value, one.dirty]).sort()
      const kept = [...server.entries.values()].map((one) => [one.id, one.value, 0]).sort()
      expect(held, `seed ${seed}`).toEqual(kept)
    }
  })
  test('keeps everything on the device when the account has no time records yet', async () => {
    const disk = memoryDisk('old')
    await disk.put([row('a', 'mine')])
    await exchange(
      disk,
      OLD_SERVER,
      () => [{ kind: 'span', id: 'a' }],
      () => undefined,
    )
    expect(await disk.rows()).toEqual([row('a', 'mine')])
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
