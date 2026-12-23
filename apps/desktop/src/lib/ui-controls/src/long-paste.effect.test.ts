import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const asked = vi.hoisted(() => ({
  open: true,
  ready: true,
  question: '',
  turns: [],
  running: false,
  asked: [],
  trouble: null,
  context: null,
  texts: [] as { id: string; label: string }[],
  close: () => undefined,
  ask: () => undefined,
  stop: () => undefined,
  drop: () => undefined,
  take: vi.fn(),
  refuse: vi.fn(),
  dropText: () => undefined,
}))
vi.mock('../../ai-chat/src/api', () => ({ sidebarParts: () => Promise.resolve({ quick: asked }) }))
const QuickQuestion = (await import('../../ai-sidebar/src/QuickQuestion.svelte')).default
let target: HTMLElement
let drawn: ReturnType<typeof mount> | undefined
const LONG = 'The heron stands still in the shallows. '.repeat(3_000)
function pasted(field: HTMLElement, text: string) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: { files: [], getData: (kind: string) => (kind === 'text/plain' ? text : '') },
  })
  field.dispatchEvent(event)
  flushSync()
  return event
}
beforeEach(() => {
  target = document.createElement('div')
  document.body.append(target)
  asked.take.mockClear()
  asked.refuse.mockClear()
})
afterEach(() => {
  if (drawn) void unmount(drawn)
  drawn = undefined
  target.remove()
})
describe('a very long paste', () => {
  test('into the quick question comes in as text beside the field', () => {
    drawn = mount(QuickQuestion, { target, props: {} })
    flushSync()
    const field = target.querySelector('textarea')
    if (!field) throw new Error('no field')
    expect(pasted(field, LONG).defaultPrevented).toBe(true)
    expect(asked.take).toHaveBeenCalledWith('Text', LONG)
    expect(pasted(field, 'a short line').defaultPrevented).toBe(false)
    expect(asked.take).toHaveBeenCalledTimes(1)
    pasted(field, 'x'.repeat(2_000_001))
    expect(asked.take).toHaveBeenCalledTimes(1)
    expect(asked.refuse).toHaveBeenCalledOnce()
  })
})
