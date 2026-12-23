import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { CHANNEL } from '../../src/lib/quick-add/src/channel'
import type { Entry } from '../../src/lib/quick-add/src/entry'
import QuickAdd from '../../src/lib/quick-add/src/QuickAdd.svelte'
import Window from '../../src/lib/quick-add/src/Window.svelte'
import { elapse, settle } from './settle'

const invoked = vi.hoisted((): string[] => [])
vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  invoke: (command: string) => {
    invoked.push(command)
    return Promise.resolve(undefined)
  },
}))
let shown: ReturnType<typeof mount> | undefined
afterEach(async () => {
  vi.useRealTimers()
  if (shown) await unmount(shown)
  document.body.replaceChildren()
  invoked.length = 0
})
const field = () => document.querySelector<HTMLInputElement>('input.field')!
function type(words: string) {
  field().value = words
  field().dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
const enter = () => field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
function draw(onsubmit: (entry: Entry) => Promise<boolean>) {
  const props = { langs: ['en'], smart: false, onsubmit, ondone: () => undefined, onclose: () => undefined }
  shown = mount(QuickAdd, { target: document.body, props })
  flushSync()
}
test.each([
  [false, 'Call Ada'],
  [true, ''],
])('a task taken: %s leaves %j in the field', async (taken, left) => {
  draw(() => Promise.resolve(taken))
  type('Call Ada')
  enter()
  await settle()
  expect(field().value).toBe(left)
})
test('a task on its way is handed over once, and what is typed after it stays', async () => {
  const handed: string[] = []
  let answer!: (taken: boolean) => void
  draw((entry) => {
    handed.push(entry.title)
    return new Promise((resolve) => (answer = resolve))
  })
  type('Call Ada')
  enter()
  enter()
  await settle()
  type('Buy milk')
  answer(true)
  await settle()
  expect(handed).toEqual(['Call Ada'])
  expect(field().value).toBe('Buy milk')
})
test('every line pasted becomes a task of its own', async () => {
  const handed: string[] = []
  draw((entry) => Promise.resolve(handed.push(entry.title) > 0))
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { getData: () => 'Milk\nCall Ada' } })
  field().dispatchEvent(event)
  flushSync()
  document.querySelector<HTMLButtonElement>('.pasted .add')?.click()
  await settle()
  expect(handed).toEqual(['Milk', 'Call Ada'])
})
test('the window over other apps keeps the words where no window of the app answers', async () => {
  vi.useFakeTimers()
  shown = mount(Window, { target: document.body })
  flushSync()
  type('Call Ada')
  enter()
  await elapse(60_000)
  flushSync()
  expect(invoked).not.toContain('quick_add_hide')
  expect(field().value).toBe('Call Ada')
  const sent: unknown[] = []
  const app = new BroadcastChannel(CHANNEL)
  app.onmessage = (event: MessageEvent) => sent.push(event.data)
  enter()
  await elapse(100)
  app.close()
  expect(sent).toContainEqual(expect.objectContaining({ kind: 'task' }))
})
