import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { signedInOffline } from '../../../../test/signed-in-offline'
import { startTodos, todos } from '../src/api'

test('started offline while signed in, the account’s own todos open, and signed out the ones of nobody', async () => {
  const account = await signedInOffline('u_ana')
  startTodos()
  await vi.waitFor(() => expect(todos.openedFor).toBe('u_ana'))
  account.token = null
  await vi.waitFor(() => expect(todos.openedFor).toBeNull())
})
