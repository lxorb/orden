import { expect, test, vi } from 'vitest'
import './view/host-here'
import { chatsOn, KINDS_KEY } from '../../gates/src/api'
import { workspace } from '../../workspace/src/api'
import { demoChats } from './demo'
import { ChatPage } from './view/chat.svelte'
import { store } from './view/source.svelte'

test('a demo plays a chat of its own people in memory, opens it in a tab, and leaves the kept settings alone (#2407)', async () => {
  const kept = localStorage.getItem(KINDS_KEY)
  const demo = await demoChats({ id: 'ana', name: 'Ana' })
  const path = demo.add('/Launch', 'launch', [{ id: 'ben', name: 'Ben Ortiz' }])
  expect(path).toBe('/Launch/launch.chat')
  const chat = (await store().chatAt(path)) ?? ''
  await vi.waitFor(() => expect(store().entry(chat)?.name).toBe('launch'))
  const page = new ChatPage(chat)
  await vi.waitFor(() => {
    expect(page.members.map((one) => one.name)).toEqual(['Ana', 'Ben Ortiz'])
    demo.typing(path, 'ben')
    expect(page.view.presence.typing.map((one) => one.who)).toEqual(['user:ben'])
  })
  const said = demo.say(path, 'ben', 'The launch notes are in **Plan**')
  await vi.waitFor(() =>
    expect(page.messages.at(-1)).toMatchObject({
      id: said,
      author: 'user:ben',
      body: 'The launch notes are in **Plan**',
    }),
  )
  expect(page.view.presence.typing).toEqual([])
  demo.react(path, said ?? '', 'ana', '🎉')
  demo.react(path, said ?? '', 'ben', '🎉')
  const shot = demo.picture(path, 'ben', 'data:image/png;base64,QQ==', {
    width: 800,
    height: 600,
    name: 'launch.png',
    caption: 'The new page',
  })
  await vi.waitFor(() => expect(page.messages.at(-1)?.id).toBe(shot))
  expect(page.messages.find((one) => one.id === said)?.reactions).toEqual({ '🎉': ['user:ana', 'user:ben'] })
  const posted = page.messages.at(-1)
  expect(posted).toMatchObject({ author: 'user:ben', body: 'The new page' })
  expect(posted?.files[0]).toMatchObject({ name: 'launch.png', type: 'image/png', width: 800, height: 600 })
  expect(await store().files.url(chat, posted?.files[0]?.hash ?? '')).toMatch(/^blob:/)
  expect(demo.say('/Launch/nowhere.chat', 'ben', 'lost')).toBe(null)
  page.close()
  expect(chatsOn()).toBe(true)
  expect(localStorage.getItem(KINDS_KEY)).toBe(kept)
  demo.open(path)
  expect(workspace.tabs.find((one) => one.path === path)?.kind).toBe('channel')
})
