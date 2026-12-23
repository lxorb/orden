import { describe, expect, test } from 'vitest'
import { FakeTimeServer, memoryDisk, OLD_SERVER } from './fake-server'
import { exchange } from './exchange'
import { isWaiting, Ledger, type Row, SENT, UNSENT } from './ledger'
import { activityOf, spanOf } from './records'

const row = (id: string, note: string, dirty: Row['dirty'] = UNSENT): Row => ({
  kind: 'span',
  id,
  value: { note },
  dirty,
  at: 0,
})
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
  test('in any order of what the windows of one disk and another device do, and whatever message is lost, the disk ends with what the account has, and a change that arrived is not sent again over a newer one from elsewhere', async () => {
    for (let seed = 1; seed <= 3000; seed += 1) {
      let state = seed
      const any = (below: number) => (state = (state * 48_271) % 2_147_483_647) % below
      const most = 1 + (seed % 2)
      const server = new FakeTimeServer()
      const disk = memoryDisk('one')
      const noteOf = (value: Row['value'] | undefined) => String(value?.note)
      const arrived: Record<string, true> = {}
      const newest: Record<string, string> = {}
      let pulled = 0
      const pushed = async (changes: Parameters<FakeTimeServer['push']>[0]) => {
        const lost = any(8)
        if (lost === 0) throw new Error('the request was lost')
        for (const { id, value } of changes) {
          const now = server.entries.get(`span:${id}`)
          const theirs = now && now.seq <= pulled && noteOf(now.value).startsWith('there')
          const alone = most === 1 && onDisk.some((one) => one.id === id && one.dirty === SENT)
          if (theirs && alone) expect(arrived, `seed ${seed}`).not.toHaveProperty(noteOf(value))
          arrived[noteOf(value)] = true
        }
        const last = await server.push(changes)
        if (lost === 1) throw new Error('the answer was lost')
        return last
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
      const slowServer = {
        pull: slowly(async (since: number) => {
          const page = await server.pull(since)
          pulled = page.cursor
          return page
        }),
        push: slowly(pushed),
      }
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
        if (doing === 0) await disk.put([row(id, (newest[id] = `here ${(written += 1)}`))])
        else if (doing === 1) await server.push([{ kind: 'span', id, value: { note: `there ${(written += 1)}` } }])
        else if (doing === 2 && windows < most) {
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
      const ledger = new Ledger()
      ledger.take(await disk.rows())
      await exchange(
        disk,
        server,
        (most) => ledger.pending(most),
        (rows) => ledger.take(rows),
      )
      const held = (await disk.rows()).map((one) => [one.id, one.value, one.dirty]).sort()
      const kept = [...server.entries.values()].map((one) => [one.id, one.value, 0]).sort()
      expect(held, `seed ${seed}`).toEqual(kept)
      for (const { id, value } of await disk.rows()) {
        if (most === 1 && noteOf(value).startsWith('here')) expect(noteOf(value), `seed ${seed}`).toBe(newest[id])
      }
    }
  })
  test('keeps everything on the device when the account has no time records yet', async () => {
    const disk = memoryDisk('old')
    await disk.put([row('a', 'mine')])
    await exchange(
      disk,
      OLD_SERVER,
      () => [row('a', 'mine')],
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
