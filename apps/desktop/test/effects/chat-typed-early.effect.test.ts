import { fileNameOf } from '@orden/chats/file-name'
import { EditorView } from '@orden/editor'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { settle } from './settle'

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
const { chatHosting, loadChatTab } = await import('../../src/lib/chats-client/src/api')
const ChatTab = (await loadChatTab()).default
const Lightbox = (await import('../../src/lib/chats-client/src/view/Lightbox.svelte')).default
const { menu } = await import('../../src/lib/ui-kit/src/api')
let drawn: ReturnType<typeof mount> | undefined
let target: HTMLElement
let chats: Awaited<ReturnType<InstanceType<typeof MemoryServer>['store']>>
let chat: string
beforeEach(async () => {
  const server = new MemoryServer('user:me')
  chat = server.add('/spaces/Team/General.chat', [{ who: 'user:me', name: 'Me', role: 'owner' }])
  chats = await server.store()
  useStore(chats)
  workspace.changeSpaces(() => [{ id: 'team', name: 'Team', root: '/spaces/Team' }])
  workspace.activeSpaceId = 'team'
  open()
})
function open() {
  if (drawn) void unmount(drawn)
  target = document.body.appendChild(document.createElement('div'))
  drawn = mount(ChatTab, {
    target,
    props: { tab: { path: '/spaces/Team/General.chat', note: { shared: null, text: '' } } as never },
  })
  flushSync()
}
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
const editor = (within = target) => {
  const field = within.querySelector<HTMLElement>('.composer .cm-editor')
  return field ? EditorView.findFromDOM(field) : null
}
const editorText = (within = target) => editor(within)?.state.doc.toString() ?? null
const write = (words: string) =>
  editor()?.dispatch({ changes: { from: 0, to: editor()?.state.doc.length ?? 0, insert: words } })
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
test('a chat open while its reader signs out is off the screen until somebody is signed in, and then goes on', async () => {
  await vi.waitFor(() => expect(editorText()).toBe(''))
  await chats.forget()
  expect(target.querySelector('.composer, .message')).toBeNull()
  await chats.start('me')
  await chats.post(chat, { body: 'Back again', account: 'me' })
  await vi.waitFor(() => expect(target.querySelector('.message .body')?.textContent).toContain('Back again'))
})
async function rewriteScheduled() {
  const waiting = await vi.waitFor(() => {
    const found = target.querySelector<HTMLElement>('.composer .waiting')
    if (!found) throw new Error('nothing scheduled is shown')
    return found
  })
  waiting.click()
  const scheduled = menu.items[0] as { more: () => Promise<{ run: () => void }[]> }
  const [edit] = await scheduled.more()
  edit?.run()
  flushSync()
}
async function editSent(): Promise<HTMLTextAreaElement> {
  const up = new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true })
  editor()?.contentDOM.dispatchEvent(up)
  return vi.waitFor(() => {
    const field = target.querySelector<HTMLTextAreaElement>('.message textarea')
    if (!field) throw new Error('the message is not being edited')
    return field
  })
}
test('the draft, a scheduled message and a sent one each keep the words written for them until they are sent or cancelled', async () => {
  await chats.post(chat, { body: 'Sent', account: 'me' })
  await chats.post(chat, { body: 'Later', account: 'me', sendAt: Date.now() + 3_600_000 })
  open()
  await vi.waitFor(() => expect(editorText()).toBe(''))
  const sent = await editSent()
  sent.value = 'Sent, and more'
  sent.dispatchEvent(new Event('input', { bubbles: true }))
  write('Half a thought')
  await rewriteScheduled()
  expect(editorText()).toBe('Later')
  write('Much later')
  chats.drafts.offer(chat, '[[Plan]]')
  expect(editorText()).toBe('Much later')
  open()
  await vi.waitFor(() => expect(editorText()).toBe('Half a thought\n\n[[Plan]]'))
  chats.drafts.offer(chat, '[[Budget]]')
  flushSync()
  expect(editorText()).toBe('Half a thought\n\n[[Plan]]\n\n[[Budget]]')
  await rewriteScheduled()
  expect(editorText()).toBe('Much later')
  target.querySelector<HTMLElement>('.composer .aside button')?.click()
  flushSync()
  expect(editorText()).toBe('Half a thought\n\n[[Plan]]\n\n[[Budget]]')
  write('')
  expect((await editSent()).value).toBe('Sent, and more')
})
test('words being sent cannot be scheduled too, so they leave the composer once', async () => {
  await vi.waitFor(() => expect(editorText()).toBe(''))
  write('Only once')
  flushSync()
  const send = target.querySelector('.composer .send')
  send?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  const [later] = menu.items as { run: () => void }[]
  const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  editor()?.contentDOM.dispatchEvent(enter)
  later?.run()
  await vi.waitFor(() => expect(target.querySelector('.message .body')?.textContent).toContain('Only once'))
  expect(await chats.scheduled(chat)).toEqual([])
})
test('a question for Orden stays in the composer until Orden has taken it', async () => {
  const { host, hostChats } = await chatHosting()
  const answers = [false, true]
  const askOrden = vi.fn(() => Promise.resolve(answers.shift() ?? false))
  const undo = hostChats({ ...host(), askOrden })
  await vi.waitFor(() => expect(editorText()).toBe(''))
  write('@orden what is due')
  flushSync()
  const enter = () =>
    editor()?.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  enter()
  await settle()
  expect([askOrden.mock.calls.length, editorText()]).toEqual([1, '@orden what is due'])
  enter()
  await vi.waitFor(() => expect(editorText()).toBe(''))
  undo()
})
test('a drag over an enlarged picture moves it, and only one over a whole picture shows the next', async () => {
  const files = ['a', 'b'].map((one) => ({
    hash: one.repeat(64),
    name: fileNameOf(`${one}.png`),
    size: 1,
    type: 'image/png',
  }))
  if (drawn) void unmount(drawn)
  drawn = mount(Lightbox, { target, props: { chat, files, start: 0, onclose: () => undefined } })
  flushSync()
  const shown = () => target.querySelector('.lightbox')?.getAttribute('aria-label')
  const enlarge = () => {
    target.querySelector<HTMLElement>('.lightbox .picture')?.click()
    flushSync()
  }
  const drag = () => {
    const stage = target.querySelector('.lightbox .stage')
    for (const [type, clientX] of [
      ['pointerdown', 300],
      ['pointermove', 100],
      ['pointerup', 100],
      ['click', 100],
    ] as const)
      stage?.dispatchEvent(new PointerEvent(type, { clientX, buttons: 1, isPrimary: true, bubbles: true }))
    flushSync()
  }
  enlarge()
  drag()
  expect(shown()).toBe('a.png')
  enlarge()
  drag()
  expect(shown()).toBe('b.png')
})
test('a poll being written is there again after its sheet closed and the chat was opened anew, until it is sent (lxorb/orden-issues#2560)', async () => {
  const create = () => {
    target.querySelector<HTMLElement>('.composer [aria-label="Add"]')?.click()
    ;(menu.items as { label?: string; run: () => void }[]).find((one) => one.label === 'Create poll')?.run()
    flushSync()
  }
  const fields = () => [...document.querySelectorAll<HTMLInputElement>('.poll input')]
  const fill = (at: number, words: string) => {
    const field = fields()[at]
    if (!field) throw new Error('the poll has no such field')
    field.value = words
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
  }
  await vi.waitFor(() => expect(editorText()).toBe(''))
  create()
  for (const [at, words] of ['Where?', 'Library', 'Mensa'].entries()) fill(at, words)
  open()
  await vi.waitFor(() => expect(editorText()).toBe(''))
  create()
  expect(fields().map((one) => one.value)).toEqual(['Where?', 'Library', 'Mensa', ''])
  document.querySelector<HTMLElement>('.poll .send')?.click()
  await vi.waitFor(() => expect(target.querySelector('.message .poll')?.textContent).toContain('Mensa'))
  create()
  expect(fields().map((one) => one.value)).toEqual(['', '', ''])
})
test('two composers of one chat show one draft, which leaves both when either sends it', async () => {
  const [other, there] = [drawn, target]
  drawn = undefined
  open()
  await vi.waitFor(() => expect([editorText(), editorText(there)]).toEqual(['', '']))
  write('Half a thought')
  flushSync()
  expect(editorText(there)).toBe('Half a thought')
  const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
  editor(there)?.contentDOM.dispatchEvent(enter)
  await vi.waitFor(() => expect([editorText(), editorText(there)]).toEqual(['', '']))
  expect(target.querySelector('.message .body')?.textContent).toContain('Half a thought')
  if (other) void unmount(other)
})
test('a press on an old message goes there once, and the chat can then be read to its newest', async () => {
  const { ChatPage } = await import('../../src/lib/chats-client/src/view/chat.svelte')
  const jumps = vi.spyOn(ChatPage.prototype, 'jump')
  if (drawn) void unmount(drawn)
  const server = new MemoryServer('user:me')
  const long = server.add('/spaces/Team/Long.chat', [{ who: 'user:me', name: 'Me', role: 'owner' }])
  const old = server.speak(long, 'user:me', 'an old one')
  for (let at = 0; at < 130; at++) server.speak(long, 'user:me', `later ${String(at)}`)
  useStore(await server.store())
  drawn = mount(ChatTab, { target, props: { chat: long, message: { id: old }, framed: true } })
  flushSync()
  await vi.waitFor(() => expect(jumps).toHaveBeenCalledOnce())
  await jumps.mock.results[0]?.value
  const page = jumps.mock.contexts[0] as InstanceType<typeof ChatPage>
  await page.toEnd()
  await vi.waitFor(() => expect(page.view.atEnd).toBe(true))
  expect(jumps).toHaveBeenCalledOnce()
  jumps.mockRestore()
})
test.each(['me', 'bo'] as const)(
  'older messages that do not come are not asked for again until something changes, all by %s, who is blocked unless it is me (lxorb/orden-issues#2590)',
  async (who) => {
    if (drawn) void unmount(drawn)
    const server = new MemoryServer('user:me')
    const long = server.add('/spaces/Team/Long.chat', [
      { who: 'user:me', name: 'Me', role: 'owner' },
      { who: 'user:bo', name: 'Bo', role: 'write' },
    ])
    for (let at = 0; at < 130; at++) server.speak(long, `user:${who}`, `later ${String(at)}`)
    server.putBlock = () => Promise.resolve(true)
    const stateOf = server.stateOf.bind(server)
    const older = vi.fn(() => new Promise<never>((_, refuse) => setTimeout(refuse, 0, new Error('refused'))))
    server.stateOf = (id, before) => (before === undefined ? stateOf(id) : older())
    const store = await server.store()
    await store.block('user:bo')
    useStore(store)
    drawn = mount(ChatTab, { target, props: { chat: long, framed: true } })
    await vi.waitFor(() => expect(older).toHaveBeenCalled())
    await settle()
    const asked = older.mock.calls.length
    await settle()
    expect(older).toHaveBeenCalledTimes(asked)
  },
)
