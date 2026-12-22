import { EditorView } from '@orden/editor'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe = vi.fn()
    unobserve = vi.fn()
    disconnect = vi.fn()
  },
)
await import('../../src/lib/chats-client/src/view/host-here')
const { FixtureChats } = await import('../../src/lib/chats-client/src/view/fixture.svelte')
const { useStore } = await import('../../src/lib/chats-client/src/view/source.svelte')
const { workspace } = await import('../../src/lib/workspace/src/api')
const ChatTab = (await import('../../src/lib/chats-client/src/view/ChatTab.svelte')).default
let drawn: ReturnType<typeof mount> | undefined
let target: HTMLElement
beforeEach(() => {
  const chats = new FixtureChats('user:me')
  chats.add('General', [{ who: 'user:me', role: 'owner' }] as never)
  useStore(chats)
  workspace.changeSpaces(() => [{ id: 'team', name: 'Team', root: '/spaces/Team' }])
  workspace.activeSpaceId = 'team'
  target = document.body.appendChild(document.createElement('div'))
  drawn = mount(ChatTab, {
    target,
    props: { tab: { path: '/spaces/Team/General.chat', note: { shared: null, text: '' } } as never },
  })
  flushSync()
})
afterEach(() => {
  if (drawn) void unmount(drawn)
  drawn = undefined
  document.body.replaceChildren()
})
function typed(words: string): HTMLElement {
  const early = target.querySelector<HTMLElement>('.composer .first')
  if (!early) throw new Error('no field before the editor has loaded')
  early.textContent = words
  early.dispatchEvent(new Event('input', { bubbles: true }))
  return early
}
const editorText = () => {
  const field = target.querySelector<HTMLElement>('.composer .cm-editor')
  return field ? (EditorView.findFromDOM(field)?.state.doc.toString() ?? null) : null
}
test('a message typed and sent before the composer’s editor has loaded is sent', async () => {
  typed('On my way').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  await vi.waitFor(() =>
    expect(
      [...target.querySelectorAll('.chat-tab .message .body')].some((one) => one.textContent.includes('On my way')),
    ).toBe(true),
  )
  await vi.waitFor(() => expect(editorText()).toBe(''))
})
test('words typed before the composer’s editor has loaded carry into it', async () => {
  typed('Half a thought')
  await vi.waitFor(() => expect(editorText()).toBe('Half a thought'))
  expect(target.querySelector('.composer .first')).toBeNull()
})
