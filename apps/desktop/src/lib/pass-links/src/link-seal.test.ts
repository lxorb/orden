import { newKey } from '@orden/pass/crypto'
import { blank } from '@orden/pass/envelope'
import type { Login } from '@orden/pass/types'
import { describe, expect, test } from 'vitest'
import { newLinkId, openedLink, sealedLink, sharedContent } from './link-seal'

const passkey = {
  id: 'pk',
  rpId: 'example.com',
  rpName: 'Example',
  userName: 'ada',
  userDisplayName: 'Ada',
  userHandle: 'aA',
  credentialId: 'cA',
  privateKey: 'SECRET',
  algorithm: -7,
  counter: 0,
  created: 1,
  note: '',
}
describe('what a secure link holds', () => {
  test('is the item without its passkeys’ private keys, sealed to the link and its id', async () => {
    const login: Login = { ...blank('login'), title: 'Bank', password: 'pw', passkeys: [passkey] }
    expect((sharedContent(login) as Login).passkeys[0]?.privateKey).toBe('')
    expect(login.passkeys[0]?.privateKey).toBe('SECRET')
    const key = newKey()
    const id = newLinkId()
    const body = await sealedLink(key, id, login)
    expect(body).not.toContain('SECRET')
    const opened = (await openedLink(key, id, body)) as Login
    expect(opened.password).toBe('pw')
    expect(opened.passkeys[0]?.privateKey).toBe('')
    expect(await openedLink(key, newLinkId(), body)).toBe(null)
    expect(await openedLink(newKey(), id, body)).toBe(null)
  })
})
