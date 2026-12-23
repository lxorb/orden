import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'
import { signedInOffline } from '../../../../test/signed-in-offline'

const opened = vi.hoisted(() => [] as { owner: string | null; server: boolean }[])
vi.mock('./time.svelte', () => ({
  time: {
    opened: (how: { owner: string | null; server: unknown }) => {
      opened.push({ owner: how.owner, server: how.server !== null })
      return Promise.resolve()
    },
    exchange: () => Promise.resolve(),
  },
}))
vi.mock('./sense.svelte', () => ({}))
vi.mock('./reminding', () => ({}))
await import('./start.svelte')
test('started offline while signed in, the account’s own time records open, not the signed-out ones', async () => {
  const account = await signedInOffline('u_ana')
  flushSync()
  expect(opened.at(-1)).toEqual({ owner: 'u_ana', server: true })
  account.token = null
  flushSync()
  expect(opened.at(-1)).toEqual({ owner: null, server: false })
})
