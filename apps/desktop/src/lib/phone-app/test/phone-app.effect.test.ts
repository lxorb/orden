import { createRawSnippet, flushSync, mount, unmount } from 'svelte'
import { expect, onTestFinished, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import { account } from '../../accounts/src/api'
import { busy } from '../../ui-kit/src/api'
import { PhoneApp } from '../src/api'

const shows = () => [!!document.querySelector('[data-sign-in]'), !!document.querySelector('[data-chat-app]')]
test('the sign-in stands before the app, greets who came in, settles the account, and comes back for a guest; what failed is said over the app (lxorb/orden-issues#2955)', async () => {
  const children = createRawSnippet(() => ({ render: () => '<p>the app</p>' }))
  const app = mount(PhoneApp, {
    target: document.body,
    props: { name: 'Orden Chat', children, 'data-chat-app': 'list' },
  })
  onTestFinished(async () => {
    vi.useRealTimers()
    await account.signOut()
    await unmount(app)
  })
  await vi.waitFor(() => expect(shows()).toEqual([true, false]))
  vi.useFakeTimers()
  account.token = 'session'
  account.settling.begin('me')
  flushSync()
  expect([shows(), account.settling.on]).toEqual([[true, false], false])
  await elapse(2500)
  expect(shows()).toEqual([false, true])
  busy.failed('Talk could not be renamed.')
  flushSync()
  expect(document.body.textContent).toContain('Talk could not be renamed.')
  account.heardGuest({ id: 'g', name: 'Wren' })
  await elapse(0)
  expect(shows()).toEqual([true, false])
})
