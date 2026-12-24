import { type Component, flushSync, mount, unmount } from 'svelte'
import { beforeEach, onTestFinished, vi } from 'vitest'

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe = () => undefined
    unobserve = () => undefined
    disconnect = () => undefined
  },
)
Element.prototype.scrollIntoView = () => undefined
Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    finished: Promise.resolve(),
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
  }) as unknown as Animation

const nothing = () => vi.fn((..._said: unknown[]): unknown => undefined)
const fresh = () => ({
  text: '',
  chips: [] as unknown[],
  dropped: [] as string[],
  popover: null as string | null,
  host: 'side',
  listing: false,
  listQuery: '',
  head: null as Record<string, unknown> | null,
  heads: [] as unknown[],
  every: [] as unknown[],
  turns: [] as unknown[],
  thread: null as object | null,
  queue: [] as unknown[],
  holding: null as string | null,
  editing: null as string | null,
  heldWords: null as string | null,
  editedWords: null as string | null,
  running: [] as string[],
  unread: new Set<string>(),
  states: new Map<string, string>(),
  pending: {} as Record<string, unknown>,
  steering: {},
  resets: {} as Record<string, unknown>,
  watched: {} as Record<string, unknown>,
  models: {} as Record<string, unknown[]>,
  provider: { id: 'p', kind: 'compatible', model: 'm', name: 'Fake' } as object | null,
  model: null as object | null,
  root: '/n/Work' as string | null,
  busy: false,
  stoppable: false,
  canSteer: false,
  changing: false,
  unfolded: false,
  focusAsked: 0,
  trouble: null as string | null,
  working: (_id: string): boolean => false,
  threadOf: (_id: string): object | null => null,
  loadModels: () => Promise.resolve(),
  peek: () => () => undefined,
  saw: vi.fn((_id: string) => Promise.resolve()),
  openThread: vi.fn((_id: string) => Promise.resolve()),
  chooseModel: vi.fn((_provider: string, _model: string) => Promise.resolve(true)),
  newThread: nothing(),
  showThreads: nothing(),
  focus: nothing(),
  taken: nothing(),
  submit: nothing(),
  steer: nothing(),
  setMode: nothing(),
  nextMode: nothing(),
  startEdit: nothing(),
  cancelEdit: nothing(),
  typeEdit: nothing(),
  resend: nothing(),
  retryWith: nothing(),
  holdQueued: nothing(),
  typeHeld: nothing(),
  changeQueued: nothing(),
  letQueuedGo: nothing(),
  steerQueued: nothing(),
  moveQueued: nothing(),
})
export const panel = $state(fresh())
beforeEach(() => void Object.assign(panel, fresh()))

export const you = (id: string, text: string, attachments: unknown[] = []) => ({
  id,
  role: 'you',
  at: 1,
  parts: [],
  draft: { text, attachments },
})
export const model = (id: string, ...parts: unknown[]) => ({ id, role: 'model', at: 2, parts })
export const listed = (id: string, updated: number, more: object = {}) => ({
  id,
  title: id,
  updated,
  state: 'done',
  provider: 'p',
  model: 'm',
  ...more,
})
export function draw(component: Component<never>, props: object = {}) {
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(component as Component<object>, { target, props })
  flushSync()
  let open = true
  const close = () => {
    if (open) void unmount(shown)
    open = false
    target.remove()
  }
  onTestFinished(close)
  const texts = (selector: string) => [...target.querySelectorAll(selector)].map((one) => one.textContent.trim())
  const button = (words: string) =>
    [...target.querySelectorAll('button')].find(
      (one) => one.textContent.trim() === words || one.getAttribute('aria-label') === words,
    )
  return { target, close, texts, button }
}
export function press(at: Element | null | undefined, key: string, more: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more })
  at?.dispatchEvent(event)
  flushSync()
  return event
}
export function type(field: HTMLInputElement | HTMLTextAreaElement | null, words: string): void {
  if (!field) throw new Error('no field')
  field.value = words
  field.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
