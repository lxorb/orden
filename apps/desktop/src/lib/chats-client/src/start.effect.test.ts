import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { signedInOffline } from '../../../../test/signed-in-offline'
import { chatSpaces } from '../../gates/src/api'
import { chatStore, wakeChats } from './api'

test('started offline, the chats kept here open for who is signed in here, and for nobody after a sign-out or in the session of another', async () => {
  chatSpaces.everywhere = true
  const { chats } = await chatStore()
  await wakeChats()
  const account = await signedInOffline('ana')
  await vi.waitFor(() => expect([chats.accountId, chats.me, account.unreached]).toEqual(['ana', 'user:ana', true]))
  const known = localStorage.getItem('orden:account-known') ?? ''
  await account.signOut()
  await settle()
  expect([chats.accountId, chats.me]).toEqual([null, null])
  localStorage.setItem('orden:session', 'the session of another')
  localStorage.setItem('orden:account-known', known)
  void account.restore()
  await settle()
  expect([chats.accountId, chats.me, account.unreached]).toEqual([null, null, true])
})
