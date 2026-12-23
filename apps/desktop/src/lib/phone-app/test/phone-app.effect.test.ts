import { createRawSnippet, flushSync, mount, unmount } from 'svelte'
import { expect, onTestFinished, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import { account } from '../../accounts/src/api'
import { PhoneApp } from '../src/api'

const shows = () => [!!document.querySelector('[data-sign-in]'), !!document.querySelector('[data-chat-app]')]
test('the sign-in stands before the app, greets who came in, settles the account, and comes back for a guest', async () => {
  const children = createRawSnippet(() => ({ render: () => '<p>the app</p>' }))
  const app = mount(PhoneApp, {
    target: document.body,
    props: { name: 'Orden Chat', children, 'data-chat-app': 'list' },
  })
  onTestFinished(async () => {
    vi.useRealTimers()
    account.token = account.guest = null
    await unmount(app)
  })
  await vi.waitFor(() => expect(shows()).toEqual([true, false]))
  vi.useFakeTimers()
  account.token = 'session'
  account.settling = true
  flushSync()
  expect([shows(), account.settling]).toEqual([[true, false], false])
  await elapse(2500)
  expect(shows()).toEqual([false, true])
  account.guest = { id: 'g', name: 'Wren' }
  await elapse(0)
  expect(shows()).toEqual([true, false])
})
