import { mount, unmount } from 'svelte'
import './host-here'
import { afterEach, expect, test, vi } from 'vitest'
import { settle } from '../../../../../test/effects/settle'

const { prompt } = await import('../../../ui-kit/src/api')
const { workspace } = await import('../../../workspace/src/api')
const { chatHosting } = await import('../api')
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
test('a chat stays open with its tab, in front or not, until its file is locked or the tab is closed (lxorb/orden-issues#3512)', async () => {
  const lab = { id: 'lab', name: 'Lab', root: '/spaces/Lab' }
  workspace.changeSpaces(() => [lab, { id: 'home', name: 'Home', root: '/spaces/Home' }])
  await workspace.showSpace('lab')
  const path = '/spaces/Lab/Lab talk.chat'
  const server = new MemoryServer('user:me')
  const chat = server.add(path, [{ who: 'user:me', name: 'Me', role: 'owner' }])
  useStore(await server.store())
  const host = (await chatHosting()).host()
  expect(await host.staysOpen(chat)).toBe(false)
  host.showChat(path, 'Lab talk', {})
  const tab = workspace.activeTabId ?? ''
  await workspace.showSpace('home')
  expect([workspace.activeTabId === tab, await host.staysOpen(chat)]).toEqual([false, true])
  const locked = vi.spyOn(workspace.protection, 'locked').mockReturnValue(true)
  expect(await host.staysOpen(chat)).toBe(false)
  locked.mockRestore()
  await workspace.showSpace('lab')
  expect(await host.staysOpen(chat)).toBe(true)
  workspace.close(tab)
  expect(await host.staysOpen(chat)).toBe(false)
})
test('a chat made for a category stands in it, also where the account made it without one (lxorb/orden-issues#2606)', async () => {
  const server = new MemoryServer('user:me')
  const made = await server.store()
  useStore(made)
  const makes = server.makeCategory.bind(server)
  vi.spyOn(server, 'makeCategory').mockImplementationOnce(async (space, name) => {
    await makes(space, name)
    throw new TypeError('the answer was lost')
  })
  const category = await made.makeCategory('/spaces/Lab', 'Trips')
  expect((await server.listChats()).categories?.map((one) => one.id)).toEqual([category])
  await made.make('/spaces/Lab', 'Rome', category)
  const makeIn = (space: string, name: string) => {
    const chat = server.add(`${space}/${name}.chat`, [{ who: 'user:me', name: 'Me', role: 'owner' }])
    made.relisted()
    return Promise.resolve(chat)
  }
  const remote = { makeIn, rename: vi.fn(), remove: vi.fn() }
  const undo = (await chatHosting()).hostChats({ remote, makesIn: () => '/spaces/Lab' })
  vi.spyOn(prompt, 'ask').mockResolvedValue('Oslo')
  const target = document.createElement('div')
  document.body.append(target)
  const panel = mount(ChatsPanel, { target })
  await settle()
  target.querySelector<HTMLElement>('[aria-label="New chat in Trips"]')?.click()
  await vi.waitFor(() => expect(made.list.map((one) => one.category)).toEqual([category, category]))
  undo()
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
