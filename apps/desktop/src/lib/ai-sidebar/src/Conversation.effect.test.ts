import { flushSync, tick } from 'svelte'
import { beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { pass } from '../../../../test/effects/settle'
import { agentMarks } from '../../workspace/src/api'
import { draw, listed, model, panel, press, type, you } from '../test/stage.svelte'

vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
const drawnFor = vi.hoisted(() => [] as string[])
vi.mock('./drawn', async (actual) => {
  const real = await actual<typeof import('./drawn')>()
  return {
    answerHtml: (markdown: string, options?: { live?: boolean }) => {
      if (!options?.live) drawnFor.push(markdown)
      return real.answerHtml(markdown, options)
    },
  }
})
const sizing: (() => void)[] = []
vi.stubGlobal(
  'ResizeObserver',
  class {
    constructor(heard: () => void) {
      sizing.push(heard)
    }
    observe = () => undefined
    unobserve = () => undefined
    disconnect = () => undefined
  },
)
const Conversation = (await import('./Conversation.svelte')).default
const { compacting } = await import('../../ai-chat/src/late')
const conversation = () => draw(Conversation, { ready: true })
const HEAD = { id: 'c1', parent: null, kept: true }
const words = (text: string) => ({ kind: 'text', text })
const calls = (id: string) => ({ kind: 'tool', id, verb: 'files', args: {}, state: 'ok' })
const cards = (target: HTMLElement) => [...target.querySelectorAll('.asking')]
beforeEach(() => {
  sizing.length = 0
  drawnFor.length = 0
  agentMarks.asks = []
})
function scrolled(target: HTMLElement, to: number) {
  const talk = target.querySelector<HTMLElement>('.talk')
  if (!talk) throw new Error('no talk')
  talk.scrollTop = to
  talk.dispatchEvent(new Event('scroll'))
  flushSync()
}
test('the face shimmers under an answer under way, whatever it holds so far, and goes with its end (lxorb/orden-issues#1743)', () => {
  const tool = { kind: 'tool', id: 't', verb: 'bash', args: {}, state: 'ok' }
  for (const parts of [[], [words('A short update.')], [words('A short update.'), tool]]) {
    panel.turns = [you('u4', 'go on'), model('m4', ...parts)]
    for (const working of [true, false]) {
      panel.working = () => working
      const { target, close } = conversation()
      expect(target.querySelectorAll('[data-motion="shimmer"]')).toHaveLength(working ? 1 : 0)
      close()
    }
  }
})
test('a chat being compacted says so, for how long, and how far where that is known (lxorb/orden-issues#3166)', async () => {
  vi.useFakeTimers()
  onTestFinished(() => void vi.useRealTimers())
  panel.head = HEAD
  panel.working = () => true
  const { target } = conversation()
  const said = () => [
    target.querySelector('.thinking')?.textContent.trim(),
    target.querySelector('[role=progressbar]')?.ariaValueNow,
  ]
  expect(said()).toEqual(['', undefined])
  compacting.begin('c1')
  await pass(65_000)
  flushSync()
  expect(said()).toEqual(['Compacting 1m 5s', undefined])
  compacting.reached('c1', 0.4)
  flushSync()
  expect(said()).toEqual(['Compacting 1m 5s', '40'])
  compacting.end('c1')
  flushSync()
  expect(said()).toEqual(['', undefined])
})
test('an unread chat open in the window in focus is read; with the window away, not', () => {
  panel.head = HEAD
  panel.unread = new Set(['c1'])
  const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
  conversation()
  expect(panel.saw).not.toHaveBeenCalled()
  focus.mockReturnValue(true)
  window.dispatchEvent(new Event('focus'))
  flushSync()
  expect(panel.saw).toHaveBeenCalledWith('c1')
  focus.mockRestore()
})
describe('the chats listed where none is open', () => {
  test('say unread and their state to a screen reader', () => {
    panel.heads = [listed('Serie 6', 1), listed('Garden', 1, { state: 'running' })]
    panel.unread = new Set(['Serie 6'])
    const { target } = conversation()
    const names = [...target.querySelectorAll('.recent .row')].map((one) => one.getAttribute('aria-label'))
    expect(names).toEqual(['Serie 6, unread, done', 'Garden, working'])
  })
  test('are the last three, and Show all brings the rest but no archived one, drawing the rows in sight', () => {
    panel.heads = [
      ...Array.from({ length: 1000 }, (_, at) => listed(`chat ${at}`, 1000 - at)),
      listed('gone', 9999, { archived: true }),
    ]
    const { target, texts } = conversation()
    expect(texts('.recent .title')).toEqual(['chat 0', 'chat 1', 'chat 2'])
    const all = target.querySelector<HTMLButtonElement>('.recent .all')
    expect(all?.textContent).toContain('1000')
    all?.click()
    flushSync()
    expect(texts('.recent .title').slice(0, 4)).toEqual(['chat 0', 'chat 1', 'chat 2', 'chat 3'])
    expect(target.querySelectorAll('.recent .item').length).toBeLessThan(60)
  })
})
test('with several questions waiting, only the newest shows the keys, the one the keys answer (lxorb/orden-issues#2168)', () => {
  panel.head = HEAD
  agentMarks.asks = ['first', 'second', 'newest'].map((id) => ({ id, step: id, thread: 'c1', summary: id }))
  panel.turns = [you('u5', 'tidy up'), model('m5', calls('first')), you('u6', 'and this'), model('m6', calls('second'))]
  const { target } = conversation()
  expect(cards(target).map((one) => one.querySelectorAll('.orden-keys').length)).toEqual([0, 0, 2])
})
test('an open question stands at the step that asked, or after the last turn, whether the answer runs or is over (lxorb/orden-issues#3307)', async () => {
  panel.head = HEAD
  panel.turns = [
    you('u7', 'tidy up'),
    model('m7', calls('one'), calls('two'), words('Not done.')),
    you('u8', 'ok'),
    model('m8', words('Fine.')),
  ]
  const ask = (id: string, step?: string, thread = 'c1') => ({ id, step, thread, summary: `May I ${id}?` })
  const all = [ask('b', 'two'), ask('a', 'one'), ask('lost', 'gone'), ask('none'), ask('else', 'one', 'c2')]
  for (const running of [['c1'], []]) {
    panel.running = running
    agentMarks.asks = all
    const { target, close } = conversation()
    const said = () => target.textContent.match(/May I \w+|Fine\./g)
    expect(said()).toEqual(['May I a', 'May I b', 'Fine.', 'May I lost', 'May I none'])
    agentMarks.asks = []
    await vi.waitFor(() => expect(said()).toEqual(['Fine.']))
    close()
  }
})
test('a long chat draws its last turns first, earlier ones as it is scrolled up, and each finished answer once', async () => {
  const PAIRS = 60
  const pair = (at: number) => [you(`u${at}`, `Question ${at}`), model(`m${at}`, words(`Answer ${at}: $x^{${at}}$`))]
  panel.head = HEAD
  panel.turns = Array.from({ length: PAIRS }, (_, at) => pair(at)).flat()
  const { target, texts } = conversation()
  expect(texts('.said .bubble')).toHaveLength(20)
  expect(texts('.said .bubble').at(-1)).toBe('Question 59')
  const first = new Set(drawnFor)
  expect(drawnFor).toHaveLength(20)
  panel.turns = Array.from({ length: PAIRS }, (_, at) => pair(at)).flat()
  flushSync()
  drawnFor.length = 0
  panel.head = { ...HEAD, answer: 'live' }
  const before = panel.turns
  for (const said of ['Here', 'Here is $y', 'Here is $y$ and more']) {
    panel.turns = [...before, you('asked', 'And?'), model('live', words(said))]
    flushSync()
  }
  panel.head = HEAD
  flushSync()
  expect(drawnFor.filter((one) => first.has(one))).toEqual([])
  drawnFor.length = 0
  scrolled(target, 0)
  await tick()
  expect(texts('.said .bubble')[0]).toBe('Question 30')
  expect(drawnFor).toHaveLength(10)
  expect(drawnFor.filter((one) => first.has(one))).toEqual([])
})
test('a question just sent leaves the answer before it as it was, not drawn again as one being written', () => {
  panel.head = HEAD
  panel.turns = [you('u1', 'Herons?'), model('m1', words('Herons stand still.'))]
  const { target } = conversation()
  const before = target.querySelector('.words')
  expect(before?.classList.contains('live')).toBe(false)
  panel.pending = { c1: { text: 'And egrets?', attachments: [] } }
  panel.running = ['c1']
  flushSync()
  expect(target.querySelector('.words.live')).toBeNull()
  expect(target.querySelector('.words')).toBe(before)
  panel.pending = {}
  flushSync()
  expect(target.querySelector('.words.live')).toBeNull()
  panel.head = { ...HEAD, answer: 'm2' }
  panel.turns = [...panel.turns, you('u2', 'And egrets?'), model('m2', words('Egrets'))]
  flushSync()
  expect(target.querySelectorAll('.words.live')).toHaveLength(1)
  expect(target.querySelector('.words')).toBe(before)
})
describe('a chat longer than its panel', () => {
  function long(turns: unknown[] = [you('u1', 'one'), you('u2', 'two')]) {
    panel.head = HEAD
    panel.turns = turns
    const { target } = conversation()
    const talk = target.querySelector<HTMLElement>('.talk')
    if (!talk) throw new Error('no talk')
    let tall = 300
    let grown = 2000
    Object.defineProperty(talk, 'clientHeight', { get: () => tall })
    Object.defineProperty(talk, 'scrollHeight', { get: () => (tall ? grown : 0) })
    const resized = (height: number) => {
      tall = height
      for (const heard of sizing) heard()
    }
    resized(300)
    const grows = (height: number) => (grown = height)
    return { target, talk, resized, grows, to: (top: number) => scrolled(target, top) }
  }
  test('is at its end again when its side panel comes back if it followed it, and else where it was (#2505)', () => {
    const { talk, resized, to } = long()
    resized(0)
    to(300)
    resized(300)
    expect(talk.scrollTop).toBe(2000)
    to(1700)
    to(400)
    resized(0)
    resized(300)
    expect(talk.scrollTop).toBe(400)
  })
  test('is followed though its answer grew before the last scroll was heard, and a reader who went up is left alone', () => {
    const { talk, resized, grows, to } = long()
    to(1700)
    grows(2100)
    to(1700)
    expect(talk.scrollTop).toBe(2100)
    grows(2150)
    resized(300)
    expect(talk.scrollTop).toBe(2150)
    to(1500)
    grows(2200)
    resized(300)
    to(1500)
    expect(talk.scrollTop).toBe(1500)
  })
  test('is left by a small step up, and the way back follows an answer that grew on the way', () => {
    const { target, talk, grows, to } = long()
    to(1700)
    to(1690)
    grows(2100)
    to(1680)
    expect(talk.scrollTop).toBe(1680)
    const glides = vi.fn()
    talk.scrollTo = glides
    target.querySelector<HTMLElement>('.down')?.click()
    expect(glides).toHaveBeenCalled()
    grows(2300)
    to(1750)
    expect(talk.scrollTop).toBe(1750)
    to(1800)
    expect(talk.scrollTop).toBe(2300)
  })
  test('stays where the reader opened something in it, until it is closed or they send again', () => {
    const step = { kind: 'tool', id: 't', verb: 'bash', args: {}, state: 'ok', result: { text: 'done', images: [] } }
    const { target, talk, resized, grows, to } = long([you('u1', 'one'), model('m1', step)])
    const toggle = () => {
      target.querySelector<HTMLElement>('[aria-expanded]')?.click()
      flushSync()
    }
    const now = (height: number) => {
      grows(height)
      resized(300)
      return talk.scrollTop
    }
    to(1700)
    toggle()
    expect([now(2200), now(2300)]).toEqual([1700, 1700])
    toggle()
    expect([now(2000), now(2100)]).toEqual([2000, 2100])
    to(1800)
    toggle()
    expect(now(2200)).toBe(1800)
    panel.turns = [...panel.turns, you('u2', 'two')]
    flushSync()
    expect(now(2300)).toBe(2300)
  })
  test('is not one that lists the chats, which stay at the newest when all are shown', () => {
    panel.heads = Array.from({ length: 50 }, (_, at) => listed(`chat ${at}`, 50 - at))
    const { target, talk, resized, grows } = long([])
    talk.scrollTop = 0
    target.querySelector<HTMLElement>('.recent .all')?.click()
    flushSync()
    grows(4000)
    resized(300)
    expect(talk.scrollTop).toBe(0)
  })
})
describe('a sent message edited in place', () => {
  beforeEach(() => {
    panel.head = { id: 't' }
    panel.turns = [you('u1', 'old question'), you('u2', 'later question')]
    panel.thread = { id: 't', turns: panel.turns }
    panel.editing = { id: 'u1', text: 'old question' }
  })
  const fieldIn = (target: HTMLElement) => target.querySelector<HTMLTextAreaElement>('.said textarea')
  test('is a field with its words, focused at their end, and none while the chat answers', () => {
    const { target, texts, close } = conversation()
    const field = fieldIn(target)
    expect(field?.value).toBe('old question')
    expect(document.activeElement).toBe(field)
    expect([field?.selectionStart, field?.selectionEnd]).toEqual([12, 12])
    expect(texts('.said .bubble')).toEqual(['later question'])
    close()
    panel.running = ['t']
    expect(fieldIn(conversation().target)).toBeNull()
  })
  test('goes with Enter unless it is empty, not with Shift+Enter, and Escape and Cancel let it be', () => {
    const { target, button } = conversation()
    const field = fieldIn(target)
    type(field, '  ')
    expect(button('Send')?.disabled).toBe(true)
    press(field, 'Enter')
    type(field, 'old question, fixed')
    press(field, 'Enter', { shiftKey: true })
    expect(panel.resend).not.toHaveBeenCalled()
    press(field, 'Enter')
    expect(panel.resend).toHaveBeenCalledWith('old question, fixed')
    press(field, 'Escape')
    button('Cancel')?.click()
    expect(panel.saidEdit.end).toHaveBeenCalledTimes(2)
  })
})
describe('the chats beside the open one', () => {
  const WIDE = 300
  const at = (node: HTMLElement) => [...(node.parentElement?.children ?? [])].indexOf(node) * WIDE
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(WIDE)
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
      return at(this)
    })
    HTMLElement.prototype.scrollTo = function (this: HTMLElement, to?: ScrollToOptions | number) {
      if (typeof to === 'object') this.scrollLeft = to.left ?? 0
    }
    Object.assign(panel, {
      heads: ['new', 'mid', 'old'].map((id, n) => listed(id, 9 - n)),
      peek: vi.fn(() => () => undefined),
    })
    panel.watched = {
      old: { turns: [you('u', 'Water the garden'), model('m', { kind: 'text', text: 'Done.' })], answer: null },
    }
  })
  function opened(id: string) {
    panel.head = { id, parent: null, kept: true }
    const { target } = draw(Conversation, { ready: true })
    const box = target.querySelector<HTMLElement>('.sideways')
    if (!box) throw new Error('no chats')
    const near = () => [...box.querySelectorAll<HTMLElement>(':scope > [inert]')].map((one) => one.textContent.trim())
    const moved = async (by: number, ends = true) => {
      box.scrollLeft += by
      box.dispatchEvent(new Event('scroll'))
      flushSync()
      if (ends) box.dispatchEvent(new Event('scrollend'))
      await vi.waitFor(() => undefined)
      flushSync()
    }
    return { box, near, moved }
  }
  test('a swipe draws the end of the chat it goes to and opens that chat where it lands', async () => {
    const { near, moved } = opened('mid')
    expect(near()).toEqual(['', ''])
    await moved(WIDE / 2, false)
    expect(near()[1]).toMatch(/Water the garden.*Done\./s)
    expect(panel.openThread).not.toHaveBeenCalled()
    await moved(WIDE / 2)
    expect(panel.openThread.mock.calls).toEqual([['old', false]])
  })
  test('the newest chat has none before it and the oldest none after it', () => {
    expect([opened('new').near().length, opened('mid').near().length, opened('old').near().length]).toEqual([1, 2, 1])
  })
  test('a swipe left half way goes to the nearest chat, and one to a chat that is gone goes back', async () => {
    const { box, moved } = opened('mid')
    await moved(100)
    expect([box.scrollLeft, panel.openThread.mock.calls]).toEqual([WIDE, []])
    await moved(WIDE, false)
    panel.heads = panel.heads.slice(0, 2)
    await moved(0)
    expect([box.scrollLeft, panel.openThread.mock.calls]).toEqual([WIDE, []])
  })
  test('the order of the chats changing under a swipe does not change where it goes', async () => {
    const { moved } = opened('mid')
    await moved(WIDE / 2, false)
    panel.heads = [listed('old', 99), listed('new', 9), listed('mid', 8)]
    flushSync()
    await moved(WIDE / 2)
    expect(panel.openThread.mock.calls).toEqual([['old', false]])
  })
  test('only the wheel and fingers go sideways: a pressed mouse and the arrow keys have no room to', () => {
    const { box } = opened('mid')
    const shut = () => box.classList.contains('shut')
    const pointer = (type: string, buttons: number, pointerType = 'mouse') =>
      flushSync(() => window.dispatchEvent(new PointerEvent(type, { buttons, pointerType })))
    const key = (type: string) =>
      flushSync(() => document.body.dispatchEvent(new KeyboardEvent(type, { key: 'ArrowRight', bubbles: true })))
    pointer('pointerdown', 1, 'touch')
    expect(shut()).toBe(false)
    pointer('pointerdown', 1)
    expect(shut()).toBe(true)
    pointer('click', 0)
    expect(shut()).toBe(false)
    pointer('pointerdown', 2)
    expect(shut()).toBe(true)
    pointer('auxclick', 0)
    expect(shut()).toBe(false)
    key('keydown')
    expect(shut()).toBe(true)
    key('keyup')
    expect(shut()).toBe(false)
  })
})
