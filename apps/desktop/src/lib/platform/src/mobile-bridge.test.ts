import { afterEach, beforeEach, expect, test, vi } from 'vitest'

let asked = 0
const say = (word: string): void => {
  ;(globalThis as unknown as { __ordenFrame: (word: string) => void }).__ordenFrame(word)
}
beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  asked = 0
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('__ORDEN_SYSTEM__', {
    insets: () => '{}',
    askForTheFrame: () => {
      asked++
    },
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
test('a caller with no answer goes on with no word, within the wait', async () => {
  const { frameWord } = await import('./mobile-bridge')
  let got: string | undefined
  void frameWord().then((word) => (got = word))
  await vi.advanceTimersByTimeAsync(2000)
  expect(got).toBe('')
})
test('no word is not kept: the next caller asks again', async () => {
  const { frameWord } = await import('./mobile-bridge')
  void frameWord()
  await vi.advanceTimersByTimeAsync(2000)
  void frameWord()
  expect(asked).toBe(2)
})
test('a word said after the wait was given up on is the word from then on', async () => {
  const { frameWord } = await import('./mobile-bridge')
  const first = frameWord()
  await vi.advanceTimersByTimeAsync(5000)
  expect(await first).toBe('')
  say('the word')
  expect(await frameWord()).toBe('the word')
  expect(asked).toBe(1)
})
test('two callers at once are one question', async () => {
  const { frameWord } = await import('./mobile-bridge')
  const one = frameWord()
  const two = frameWord()
  say('the word')
  expect(await one).toBe('the word')
  expect(await two).toBe('the word')
  expect(asked).toBe(1)
})
test('nothing to ask is no word, at once', async () => {
  vi.stubGlobal('__ORDEN_SYSTEM__', undefined)
  const { frameWord } = await import('./mobile-bridge')
  expect(await frameWord()).toBe('')
})
test('an ask that throws is no word, and is asked again next time', async () => {
  let throwing = true
  vi.stubGlobal('__ORDEN_SYSTEM__', {
    insets: () => '{}',
    askForTheFrame: () => {
      asked++
      if (throwing) throw new Error('gone')
    },
  })
  const { frameWord } = await import('./mobile-bridge')
  expect(await frameWord()).toBe('')
  throwing = false
  void frameWord()
  expect(asked).toBe(2)
})
test('an empty answer is no answer: the question still waits for the word', async () => {
  const { frameWord } = await import('./mobile-bridge')
  const first = frameWord()
  say('')
  void frameWord()
  expect(asked).toBe(1)
  say('the word')
  expect(await first).toBe('the word')
})
test('what the phone hands over waits for a word that comes late, and is read with no trust in its shape', async () => {
  let handed = '{"command":7,"open":"/Notes/Plan.md","link":"orden-track://day","tick":"t1","tickOccurrence":""}'
  const bridge = { askForTheFrame: () => undefined, handed: (word: string) => (word === 'the word' ? handed : '') }
  vi.stubGlobal('__ORDEN_SYSTEM__', bridge)
  const { eachHanded } = await import('./mobile-bridge')
  const taken: unknown[] = []
  const stop = eachHanded((asked) => taken.push(asked))
  await vi.advanceTimersByTimeAsync(5000)
  expect(taken).toEqual([])
  say('the word')
  await vi.advanceTimersByTimeAsync(0)
  const nothing = { command: '', open: '', tick: '', link: '' }
  expect(taken).toEqual([
    { command: '', open: '/Notes/Plan.md', tick: 't1', tickOccurrence: '', link: 'orden-track://day' },
  ])
  const again = (globalThis as unknown as { __ordenHanded: () => void }).__ordenHanded
  for (handed of ['', 'null', '[]', 'not json']) {
    again()
    await vi.advanceTimersByTimeAsync(0)
  }
  expect(taken.slice(1)).toEqual([nothing, nothing, nothing, nothing])
  again()
  stop()
  await vi.advanceTimersByTimeAsync(0)
  expect(taken).toHaveLength(5)
})
test('a method handed out of the bridge is still called on the bridge', async () => {
  const bridge = {
    insets(this: unknown) {
      if (this !== bridge) throw new Error('non-injected object')
      return '{}'
    },
  }
  vi.stubGlobal('__ORDEN_SYSTEM__', bridge)
  const { method } = await import('./mobile-bridge')
  expect(method('insets')?.()).toBe('{}')
})
test('a state told before the word is said reaches the phone with the word, the last one only and once', async () => {
  const told: string[][] = []
  vi.stubGlobal('__ORDEN_SYSTEM__', {
    askForTheFrame: () => undefined,
    widgets: (...said: string[]) => told.push(said),
  })
  const { telling } = await import('./mobile-bridge')
  const tell = telling('widgets')
  for (const state of [1, 2, 2]) tell?.(state)
  await vi.advanceTimersByTimeAsync(5000)
  expect(told).toEqual([])
  say('the word')
  await vi.advanceTimersByTimeAsync(0)
  tell?.(2)
  await vi.advanceTimersByTimeAsync(0)
  expect(told).toEqual([['the word', '2']])
})
