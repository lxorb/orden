import './host-here'
import { expect, test, vi } from 'vitest'
import { busy } from '../../../ui-kit/src/api'

vi.mock('../../../accounts/src/account.svelte', async () => {
  const { accountDouble, userCalled } = await import('../../../accounts/test/fakes')
  const account = accountDouble()
  account.token = 'token-a'
  account.user = userCalled('a')
  return { account }
})
vi.mock('../../../gates/src/api', () => ({ chatsIn: () => true, chatsOn: () => true }))
vi.mock('../../../workspace/src/api', () => ({
  workspace: {
    activeSpace: { root: '/spaces/Lab' },
    showPanel: () => undefined,
    freeName: () => 'Chat.chat',
    loadTree: () => Promise.resolve(),
    rename: () => Promise.reject(new Error('Failed to fetch')),
  },
}))
vi.mock('./source.svelte', () => ({
  store: () => ({
    ready: true,
    make: () => Promise.resolve(null),
    dropCategory: () => Promise.resolve(false),
    entry: () => ({ path: '/spaces/Lab/Talk.chat' }),
  }),
}))
test('what the Chats list asks of the server is under way until its answer, and a refusal is said (lxorb/orden-issues#2951)', async () => {
  const { categoryMenu, named } = await import('./categories.svelte')
  const { chatsView } = await import('./chats-view.svelte')
  const { nameNewChat } = await import('./open')
  nameNewChat()
  const making = named(chatsView.naming, 'Team')
  expect(busy.active).toBe(true)
  await making
  expect([busy.active, busy.trouble]).toEqual([false, 'Team could not be written.'])
  busy.troubles.dismiss()
  chatsView.naming = { what: 'chat', id: 'c1', was: 'Talk' }
  await named(chatsView.naming, 'Crew')
  expect(busy.trouble).toBe('Talk could not be renamed.')
  busy.troubles.dismiss()
  const lab = { id: 'k1', space: 's1', name: 'Lab', place: 1 }
  categoryMenu(lab, [lab]).at(-1)?.run()
  await vi.waitFor(() => expect(busy.trouble).toBe('Lab could not be deleted.'))
})
