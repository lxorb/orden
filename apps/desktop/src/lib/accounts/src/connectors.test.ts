import { beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import type { AccountDouble, Me } from '../test/fakes'

const server = vi.hoisted(() => ({
  refuse: false,
  refuseDelete: false,
  clients: [] as { id: string; name: string }[],
  asked: [] as string[],
  held: null as (() => void)[] | null,
  account: null as AccountDouble | null,
}))
const answer = <T>(value: () => Promise<T>): Promise<T> => {
  const held = server.held
  if (!held) return value()
  return new Promise<T>((done, fail) => held.push(() => void value().then(done, fail)))
}
const no = () => Promise.reject(new Error('the service said no'))
vi.mock('./client', async (original) => ({
  ...(await original<object>()),
  api: {
    connector: (me: Me) => {
      server.asked.push('connector')
      if (server.refuse) return no()
      return me.ask(() =>
        answer(() =>
          Promise.resolve({
            exists: true,
            readOnly: true,
            lastUsedAt: null,
            clients: server.clients.map((one) => ({
              ...one,
              readOnly: true,
              createdAt: 0,
              lastUsedAt: null,
            })),
          }),
        ),
      )
    },
    disconnectClient: (_me: Me, id: string) => {
      server.asked.push(`disconnect ${id}`)
      if (server.refuse || server.refuseDelete) return no()
      server.clients = server.clients.filter((one) => one.id !== id)
      return Promise.resolve({ ok: true as const })
    },
    issueConnector: (me: Me) => {
      server.asked.push('issue')
      return me.ask(() => answer(() => (server.refuse ? no() : Promise.resolve({ token: 'mcp-secret' }))))
    },
    revokeConnector: () => {
      server.asked.push('revoke')
      return server.refuse ? no() : Promise.resolve({ ok: true as const })
    },
  },
}))
vi.mock('./account.svelte', async () => ({
  account: (server.account = (await import('../test/fakes')).accountDouble()),
}))
const switchTo = (id: string) => server.account?.signInAs(id)
async function release() {
  const held = server.held ?? []
  server.held = null
  for (const one of held) one()
  await settle()
}
function memoryStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    key: (index) => [...store.keys()][index] ?? null,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => void store.set(key, value),
    removeItem: (key) => void store.delete(key),
    clear: () => store.clear(),
  }
}
vi.stubGlobal('localStorage', memoryStorage())
let connectors: typeof import('./connectors.svelte').connectors
await import('./connectors.svelte')
beforeEach(async () => {
  localStorage.clear()
  server.refuse = false
  server.refuseDelete = false
  server.clients = [{ id: 'c1', name: 'Claude' }]
  server.asked = []
  server.held = null
  switchTo('session')
  vi.resetModules()
  ;({ connectors } = await import('./connectors.svelte'))
  connectors.restore()
})
describe('taking a client off the account', () => {
  test('goes at once and stays gone', async () => {
    await connectors.load()
    await connectors.disconnect('c1')
    expect(server.asked).toContain('disconnect c1')
    expect(connectors.clients).toEqual([])
  })
  test('says why when the service refuses, and puts the row back', async () => {
    await connectors.load()
    server.refuseDelete = true
    await connectors.disconnect('c1')
    expect(connectors.error).toBe('the service said no')
    expect(connectors.clients.map((one) => one.id)).toEqual(['c1'])
  })
})
describe('the pasted token', () => {
  test('is shown once, straight after minting', async () => {
    await connectors.createToken()
    expect(connectors.freshToken).toBe('mcp-secret')
  })
  test('what the last one may do is not what the next one is asked for', async () => {
    connectors.setReadOnly(false)
    await connectors.load()
    expect(connectors.token?.readOnly).toBe(true)
    expect(connectors.readOnly).toBe(false)
  })
  test('says why a mint did not happen', async () => {
    server.refuse = true
    await connectors.createToken()
    expect(connectors.freshToken).toBeNull()
    expect(connectors.error).toBe('the service said no')
  })
  test('says why a revoke did not happen, and keeps showing the token', async () => {
    await connectors.createToken()
    server.refuse = true
    await connectors.revokeToken()
    expect(connectors.error).toBe('the service said no')
    expect(connectors.freshToken).toBe('mcp-secret')
    expect(connectors.busy).toBe(false)
  })
})
describe('another account signing in on this device', () => {
  test('never sees the clients of the last one, even from a list still on its way', async () => {
    server.held = []
    const loading = connectors.load()
    switchTo('other')
    await release()
    await loading
    expect(connectors.clients).toEqual([])
    expect(connectors.token).toBeNull()
  })
  test('never sees a token minted for the last one', async () => {
    server.held = []
    const minting = connectors.createToken()
    switchTo('other')
    await release()
    await minting
    expect(connectors.freshToken).toBeNull()
    expect(connectors.busy).toBe(false)
  })
  test('starts without the last one’s error', async () => {
    server.refuse = true
    await connectors.createToken()
    switchTo('other')
    expect(connectors.error).toBeNull()
  })
})
