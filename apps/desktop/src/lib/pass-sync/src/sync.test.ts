import { describe, expect, test } from 'vitest'
import { PassApi, Refused } from './sync'
import { fetchCall } from './test-device'

interface Seen {
  url: string
  method: string
  body: unknown
}
function fake(answer: (seen: Seen) => { status: number; body: unknown }) {
  const seen: Seen[] = []
  const fetcher = async (request: Request): Promise<Response> => {
    const text = await request.text()
    const one: Seen = { url: request.url, method: request.method, body: text ? JSON.parse(text) : null }
    seen.push(one)
    const said = answer(one)
    return new Response(JSON.stringify(said.body), { status: said.status })
  }
  return {
    seen,
    api: new PassApi(fetchCall(fetcher, 'https://orden.test', 'tok'), () => 'device-1'),
  }
}
describe('the Pass API on the device', () => {
  test('names this device on every write so its own hub stays quiet', async () => {
    const { seen, api } = fake(() => ({ status: 200, body: { rev: 2, at: 7 } }))
    const sent = { rev: 1, key: 'a2V5', body: 'Ym9keQ==', keyVersion: 1 }
    expect(await api.putItem('vault-01', 'item-001', sent)).toEqual({
      ok: true,
      value: { rev: 2, at: 7 },
    })
    await api.deleteItem('vault-01', 'item-001', 2)
    expect(seen.map((one) => `${one.method} ${one.url}`)).toEqual([
      'PUT https://orden.test/v2/pass/items/vault-01/item-001?from=device-1',
      'DELETE https://orden.test/v2/pass/items/vault-01/item-001?rev=2&from=device-1',
    ])
    expect(seen[0]?.body).toEqual(sent)
  })
  test('tells a missing vault from an account without Pass', async () => {
    const { api } = fake(() => ({ status: 404, body: { error: 'no such vault' } }))
    expect(await api.putItem('v', 'i', { rev: 1, key: 'a', body: 'b', keyVersion: 1 })).toMatchObject({
      ok: false,
      status: 404,
      error: 'no such vault',
    })
  })
  test('throws when the server fails, so nothing is marked sent', async () => {
    const { api } = fake(() => ({ status: 503, body: { error: 'down' } }))
    await expect(api.putItem('v', 'i', { rev: 1, key: 'a', body: 'b', keyVersion: 1 })).rejects.toBeInstanceOf(Refused)
  })
  test('hands back an account out of space as a refusal, so the sync still pulls', async () => {
    const { api } = fake(() => ({ status: 507, body: { error: 'out of space' } }))
    expect(await api.putItem('v', 'i', { rev: 1, key: 'a', body: 'b', keyVersion: 1 })).toMatchObject({
      ok: false,
      status: 507,
      error: 'out of space',
    })
  })
  test('refuses changes it cannot read', async () => {
    const { api } = fake(() => ({ status: 200, body: { seq: 'x' } }))
    await expect(api.changes(0)).rejects.toThrow('unreadable')
  })
  test('reads a vault’s items page by page', async () => {
    const row = (id: string) => ({
      vault: 'vault-01',
      id,
      rev: 1,
      key: 'a2V5',
      body: 'Ym9keQ==',
      keyVersion: 1,
      at: 1,
      deleted: false,
    })
    const { seen, api } = fake((one) =>
      one.url.endsWith('after=')
        ? { status: 200, body: { items: [row('item-0001')], more: true } }
        : { status: 200, body: { items: [row('item-0002')], more: false } },
    )
    expect((await api.allVaultItems('vault-01')).map((one) => one.id)).toEqual(['item-0001', 'item-0002'])
    expect(seen[1]?.url).toBe('https://orden.test/v2/pass/vaults/vault-01/items?after=item-0001')
    const { api: still } = fake(() => ({ status: 200, body: { items: [], more: true } }))
    await expect(still.allVaultItems('vault-01')).rejects.toThrow('stops at 0 items')
  })
})
