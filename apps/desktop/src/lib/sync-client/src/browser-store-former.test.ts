import '../../sync-ports'
import 'fake-indexeddb/auto'
import { describe, expect, test } from 'vitest'
import { carryDatabase, carrySyncStores } from '../../web-backend/src/web/carry-database'
import { deviceWeb, forgetWeb, openWeb } from './browser-store'
import { get, put } from './store'

async function names(): Promise<string[]> {
  return (await indexedDB.databases()).flatMap((one) => (one.name ? [one.name] : []))
}
describe('what an older version kept in this browser under nib', () => {
  test('keeps a sync store, its device and its rows', async () => {
    const first = await openWeb('made')
    const device = first.opened.device
    await first.write([put('files', { hash: 'h', state: 'here' })])
    await first.close()
    await carryDatabase('orden-sync:made', 'nib-sync:former')
    expect(await names()).toContain('nib-sync:former')
    expect(await deviceWeb('former')).toBe(device)
    const again = await openWeb('former')
    expect(again.opened.device).toBe(device)
    expect((await again.read([get('files', 'h')]))[0]).toMatchObject({
      hash: 'h',
    })
    await again.close()
    expect(await names()).not.toContain('nib-sync:former')
    await carryDatabase('orden-sync:former', 'nib-sync:former')
    await forgetWeb('former')
    expect(await names()).not.toContain('nib-sync:former')
    expect(await names()).not.toContain('orden-sync:former')
  })
  test('brings the sync stores of accounts nobody signs in to now', async () => {
    const devices: string[] = []
    for (const account of ['one', 'two']) {
      const store = await openWeb(`made ${account}`)
      devices.push(store.opened.device)
      await store.close()
      await carryDatabase(`orden-sync:made ${account}`, `nib-sync:${account}`)
    }
    await carrySyncStores()
    expect((await names()).sort()).toEqual(['orden-sync:one', 'orden-sync:two'])
    expect([await deviceWeb('one'), await deviceWeb('two')]).toEqual(devices)
  })
})
