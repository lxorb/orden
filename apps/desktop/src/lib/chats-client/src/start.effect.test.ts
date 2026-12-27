import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { signedInOffline } from '../../../../test/signed-in-offline'
import { chatSpaces } from '../../gates/src/api'
import { chatStore, wakeChats } from './api'

const takePresses = vi.hoisted(() => vi.fn(() => Promise.resolve()))
vi.mock('../../platform/src/api', () => ({ isDesktop: true }))
vi.mock('../../notify/src/api', () => ({ takePresses }))
test('started offline, the chats kept here open for who is signed in here, and for nobody after a sign-out or in the session of another; a reply that waited for them is taken then (lxorb/orden-issues#2983)', async () => {
  chatSpaces.everywhere = true
  const { chats } = await chatStore()
  await wakeChats()
  expect([chats.ready, takePresses.mock.calls.length]).toEqual([false, 0])
  const account = await signedInOffline('ana')
  await vi.waitFor(() => expect([chats.accountId, chats.me, account.unreached]).toEqual(['ana', 'user:ana', true]))
  await vi.waitFor(() => expect([chats.ready, takePresses.mock.calls.length]).toEqual([true, 1]))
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
