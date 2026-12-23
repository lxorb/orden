import { mount, unmount } from 'svelte'
import './host-here'
import { afterEach, expect, test, vi } from 'vitest'
import { settle } from '../../../../../test/effects/settle'

const { workspace } = await import('../../../workspace/src/api')
const { MemoryServer } = await import('../memory-server')
const { useStore } = await import('./source.svelte')
const { chats } = await import('../store.svelte')
const { chatsView } = await import('./chats-view.svelte')
const ChatsPanel = (await import('./ChatsPanel.svelte')).default
const Kept = (await import('./Kept.svelte')).default

afterEach(() => {
  useStore(chats)
  chatsView.query = ''
})
test('the Chats list holds the chats of the space worked in alone, and its search finds messages there alone (#2364)', async () => {
  workspace.changeSpaces(() => [
    { id: 'lab', name: 'Lab', root: '/spaces/Lab' },
    { id: 'home', name: 'Home', root: '/spaces/Home' },
  ])
  workspace.activeSpaceId = 'lab'
  const server = new MemoryServer('user:me')
  const me = [{ who: 'user:me' as const, name: 'Me', role: 'owner' as const }]
  const lab = server.add('/spaces/Lab/Lab talk.chat', me)
  const home = server.add('/spaces/Home/Home talk.chat', me)
  server.speak(lab, 'user:me', 'the launch plan for the lab')
  server.speak(home, 'user:me', 'the launch plan for home')
  useStore(await server.store())
  const target = document.createElement('div')
  document.body.append(target)
  const panel = mount(ChatsPanel, { target })
  await settle()
  const rows = () => [...target.querySelectorAll('.entry .orden-row-label')].map((one) => one.textContent)
  expect(rows()).toEqual(['Lab talk'])
  expect(target.querySelector('.space')).toBe(null)
  workspace.activeSpaceId = 'home'
  await settle()
  expect(rows()).toEqual(['Home talk'])
  chatsView.query = 'launch'
  const found = () =>
    [...target.querySelectorAll('.orden-row-label')]
      .map((one) => one.textContent)
      .filter((line) => line.includes('launch plan'))
  await vi.waitFor(() => expect(found()).toEqual(['the launch plan for home']))
  await unmount(panel)
  target.remove()
})
test('an open Activity says when nobody answered, and shows a mention as it comes (lxorb/orden-issues#2560)', async () => {
  workspace.changeSpaces(() => [{ id: 'lab', name: 'Lab', root: '/spaces/Lab' }])
  workspace.activeSpaceId = 'lab'
  const server = new MemoryServer('user:me')
  const both = [
    { who: 'user:me' as const, name: 'Me', role: 'owner' as const },
    { who: 'user:ana' as const, name: 'Ana', role: 'write' as const },
  ]
  const chat = server.add('/spaces/Lab/Lab talk.chat', both)
  vi.spyOn(server, 'searchOnAccount').mockRejectedValueOnce(new Error('refused'))
  useStore(await server.store())
  const target = document.createElement('div')
  document.body.append(target)
  const activity = mount(Kept, { target, props: { which: 'activity' } })
  await vi.waitFor(() => expect(target.textContent).toContain('Could not reach the server'))
  server.speak(chat, 'user:ana', '@Me look at this', { mentions: ['user:me'] })
  await vi.waitFor(() => expect(target.textContent).toContain('look at this'))
  const later = server.add('/spaces/Lab/New talk.chat', both)
  server.speak(later, 'user:ana', '@Me in a new chat', { mentions: ['user:me'] })
  await vi.waitFor(() => expect(target.textContent).toContain('in a new chat'))
  await unmount(activity)
  target.remove()
})
