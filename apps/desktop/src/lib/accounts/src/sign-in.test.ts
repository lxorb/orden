import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'

const kept = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(kept))
const server = { asked: [] as string[], answer: (_response: Response): void => undefined }
vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
  server.asked.push(`${init.method ?? 'GET'} ${new URL(url).pathname}`)
  return new Promise<Response>((resolve) => (server.answer = resolve))
})
const { account, api, connectors, heardSettings, request } = await import('./api')
const { Left } = await import('../../ui-kit/src/api')
const says = (body: unknown, status = 200) => server.answer(new Response(JSON.stringify(body), { status }))
function as(id: string) {
  account.token = `token-${id}`
  account.user = { id, email: `${id}@example.org`, name: id }
  if (!account.me) throw new Error('nobody is signed in')
  return account.me
}
const asked = (count: number) => vi.waitFor(() => expect(server.asked).toHaveLength(count))
beforeEach(() => {
  kept.clear()
  server.asked = []
  connectors.error = null
})
describe('once the next person signed in', () => {
  test('an answer to the last one is not kept on the device as theirs', async () => {
    const reading = api.settings(as('ada')).catch((error: unknown) => error)
    await asked(1)
    as('bo')
    says({ settings: { preset: 'vim' } })
    expect(await reading).toBeInstanceOf(Left)
    expect(heardSettings()).toBeUndefined()
  })
  test('nothing more is asked as the last one', async () => {
    const ada = as('ada')
    as('bo')
    await expect(request('/v1/settings', { token: ada })).rejects.toBeInstanceOf(Left)
    expect(server.asked).toEqual([])
  })
  test('what went wrong for the last one is not said to them', async () => {
    as('ada')
    const minting = connectors.createToken()
    await asked(1)
    as('bo')
    says({ error: 'too many tokens' }, 400)
    await minting
    expect(connectors.error).toBeFalsy()
  })
})
