import { describe, expect, it } from 'vitest'
import { type Fetcher, breachedAccount, compromisedOf } from './breach'
import { newEnvelope } from './envelope'
import { loginOf } from './import/build'
import type { Item } from './types'

const PASSWORD = '5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8'
const SHARING = '5BAA6730767DDDF4BAE7F5992FF4F38FAE136F34'
function login(id: string, password: string, extra: Partial<Item> = {}): Item {
  return { ...newEnvelope(loginOf({ title: id, password }), 1), id, vault: 'v', rev: 1, ...extra }
}
function answering(status: number, body = ''): { fetcher: Fetcher; asked: [string, Record<string, string>][] } {
  const asked: [string, Record<string, string>][] = []
  const fetcher: Fetcher = async (url, { headers }) => {
    asked.push([url, headers])
    return { ok: status === 200, status, text: async () => body }
  }
  return { fetcher, asked }
}
describe('compromisedOf', () => {
  it('sends five hash digits with padding, once per prefix, and marks every watched login with a known password', async () => {
    const { fetcher, asked } = answering(
      200,
      `${PASSWORD.slice(5)}:9\r\n${SHARING.slice(5)}:1\r\n0000000000000000000000000000000000A:0`,
    )
    const items = [
      login('a', 'password'),
      login('b', 'orden-341009'),
      login('c', 'password'),
      login('d', ''),
      login('e', 'trashed', { trashed: 5 }),
      login('f', 'not watched', { monitored: false }),
    ]
    expect([...(await compromisedOf(items, fetcher))].sort()).toEqual(['a', 'b', 'c'])
    expect(asked).toEqual([['https://api.pwnedpasswords.com/range/5BAA6', { 'Add-Padding': 'true' }]])
  })
  it('leaves out a password the range counts zero times', async () => {
    const { fetcher } = answering(200, `${PASSWORD.slice(5)}:0`)
    expect(await compromisedOf([login('a', 'password')], fetcher)).toEqual(new Set())
  })
  it('fails when the lookup does, instead of calling the passwords safe', async () => {
    const items = [login('a', 'password')]
    for (const status of [404, 429, 503]) {
      await expect(compromisedOf(items, answering(status).fetcher)).rejects.toThrow('Have I Been Pwned')
    }
    await expect(compromisedOf(items, () => Promise.reject(new TypeError()))).rejects.toThrow('Could not reach')
  })
})
describe('breachedAccount', () => {
  it('asks HIBP v3 with the key and reads the breaches', async () => {
    const adobe = {
      Name: 'Adobe',
      Title: 'Adobe',
      Domain: 'adobe.com',
      BreachDate: '2013-10-04',
      DataClasses: ['Email addresses', 'Passwords'],
    }
    const { fetcher, asked } = answering(200, JSON.stringify([adobe, { Title: 'no name' }]))
    expect(await breachedAccount(' me+pass@example.com ', 'KEY', fetcher)).toEqual([
      {
        name: 'Adobe',
        title: 'Adobe',
        domain: 'adobe.com',
        date: '2013-10-04',
        dataClasses: ['Email addresses', 'Passwords'],
      },
    ])
    expect(asked).toEqual([
      [
        'https://haveibeenpwned.com/api/v3/breachedaccount/me%2Bpass%40example.com?truncateResponse=false',
        { 'hibp-api-key': 'KEY', 'user-agent': 'Orden' },
      ],
    ])
  })
  it('is empty on 404 and fails on every other refusal', async () => {
    expect(await breachedAccount('a@b.c', 'KEY', answering(404).fetcher)).toEqual([])
    for (const status of [401, 429, 503]) {
      await expect(breachedAccount('a@b.c', 'KEY', answering(status).fetcher)).rejects.toThrow('Have I Been Pwned')
    }
  })
})
