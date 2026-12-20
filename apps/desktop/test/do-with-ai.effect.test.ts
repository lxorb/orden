import 'fake-indexeddb/auto'
import { providePort, type SyncWorkspacePort } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { chatStore, todoWithAi } from '../src/lib/ai-chat/src/api'
import { addTask, todos, type Todo } from '../src/lib/tasks-model/src/api'
import { TodosBoard, TodosPanel } from '../src/lib/tasks-views/src/api'
import { prompt } from '../src/lib/ui-kit/src/api'

providePort('sync.account', {
  token: null,
  user: null,
  spaces: [],
  signedIn: false,
  loadSpaces: async () => undefined,
  recheck: async () => undefined,
  signedOutBy: () => false,
  forgetWithSession: () => undefined,
  askBeforeLeaving: () => undefined,
})
providePort('sync.workspace', { activeSpace: { id: 'home', name: 'Home' } } as unknown as SyncWorkspacePort)
providePort('todos.ai', {
  run: async (todo, space) => (await todoWithAi()).doWithAi(todo as Todo, space),
})
const { chat } = await chatStore()
const started = vi.spyOn(chat, 'startAside').mockImplementation(() => Promise.reject(new Error('not here')))
let close: (() => void) | undefined
afterEach(async () => {
  close?.()
  close = undefined
  prompt.dismiss()
  started.mockClear()
  document.body.replaceChildren()
  await Promise.all(todos.todos.map((one) => todos.remove(one.id)))
})
const asked = async (title: string) => {
  await vi.waitFor(() => expect(prompt.open).toBe(true))
  expect([prompt.mode, prompt.title, prompt.confirmLabel]).toEqual(['confirm', title, 'Do with AI'])
}
const press = (button: Element | null | undefined) => {
  if (!(button instanceof HTMLButtonElement)) throw new Error('no Do with AI button')
  button.click()
  flushSync()
}
describe.each([
  ['panel', TodosPanel],
  ['board', TodosBoard],
])('Do with AI in the %s', (_, View) => {
  test('a press on the row or in the open todo asks first, Cancel starts nothing, and only agreeing starts it', async () => {
    const made = await addTask(`Book the train ${String(Math.random())}`, { typed: false })
    if (!made) throw new Error('no todo')
    const title = todos.todo(made.id)?.title ?? ''
    const target = document.createElement('div')
    document.body.append(target)
    const view = mount(View, { target })
    close = () => void unmount(view)
    await vi.waitFor(() => {
      flushSync()
      expect(target.querySelector(`[data-todo="${made.id}"]`)).not.toBeNull()
    })
    press(target.querySelector(`[data-todo="${made.id}"] [data-todo-ai]`))
    await asked(title)
    expect(started).not.toHaveBeenCalled()
    prompt.dismiss()
    expect(started).not.toHaveBeenCalled()
    target.querySelector<HTMLButtonElement>(`[data-todo="${made.id}"] button.body`)?.click()
    flushSync()
    press(target.querySelector(`[data-todo-editor="${made.id}"] [data-todo-ai]`))
    await asked(title)
    expect(started).not.toHaveBeenCalled()
    prompt.submit()
    await vi.waitFor(() => expect(started).toHaveBeenCalledTimes(1))
    expect(started.mock.calls[0]?.slice(0, 2)).toEqual(['home', title])
  })
})
