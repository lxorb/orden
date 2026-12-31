import { EditorView } from '@orden/editor'
import { mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe = vi.fn()
    unobserve = vi.fn()
    disconnect = vi.fn()
  },
)
await import('../../src/lib/chats-client/src/view/host-here')
const { MemoryServer } = await import('../../src/lib/chats-client/src/memory-server')
const { useStore } = await import('../../src/lib/chats-client/src/view/source.svelte')
const { workspace } = await import('../../src/lib/workspace/src/api')
const ChatTab = (await import('../../src/lib/chats-client/src/view/ChatTab.svelte')).default
test('a note dropped on a chat is linked in the composer', async () => {
  const server = new MemoryServer('user:me')
  server.add('/spaces/Team/General.chat', [{ who: 'user:me', name: 'Me', role: 'owner' }])
  useStore(await server.store())
  workspace.changeSpaces(() => [{ id: 'team', name: 'Team', root: '/spaces/Team' }])
  workspace.activeSpaceId = 'team'
  const tab = { path: '/spaces/Team/General.chat', note: { shared: null, text: '' } } as never
  const target = document.body.appendChild(document.createElement('div'))
  const drawn = mount(ChatTab, { target, props: { tab } })
  await vi.waitFor(() => expect(target.querySelector('.composer .first')).not.toBeNull())
  const drop = new Event('drop', { bubbles: true, cancelable: true })
  const transfer = { types: ['text/orden-path'], files: [], getData: () => '/spaces/Team/Plan.md' }
  Object.defineProperty(drop, 'dataTransfer', { value: transfer })
  target.querySelector('.chat-tab')?.dispatchEvent(drop)
  expect(drop.defaultPrevented).toBe(true)
  const words = () => {
    const field = target.querySelector<HTMLElement>('.cm-editor')
    return field ? EditorView.findFromDOM(field)?.state.doc.toString() : null
  }
  await vi.waitFor(() => expect(words()).toBe('[[Plan]] '))
  workspace.tabs = [{ id: 'w', kind: 'web', address: 'https://svelte.dev/' }] as never
  const web = new Event('drop', { bubbles: true, cancelable: true })
  const getData = (one: string) => (one === 'text/orden-tab' ? 'w' : '')
  Object.defineProperty(web, 'dataTransfer', { value: { types: [], files: [], getData } })
  target.querySelector('.chat-tab')?.dispatchEvent(web)
  expect(words()).toBe('[[Plan]] https://svelte.dev/ ')
  void unmount(drawn)
})
