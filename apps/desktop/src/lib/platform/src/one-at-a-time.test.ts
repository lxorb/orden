import { expect, test } from 'vitest'
import { oneAtATime, onePerKey } from './api'

test('however often it is asked while it runs, it runs once more after that, and whoever asked waits for that run', async () => {
  const ends: (() => void)[] = []
  const run = oneAtATime(() => new Promise<void>((done) => ends.push(done)))
  let answered = false
  void run()
  void run()
  const asked = run().then(() => (answered = true))
  expect(ends).toHaveLength(1)
  ends[0]?.()
  await expect.poll(() => ends.length).toBe(2)
  expect(answered).toBe(false)
  ends[1]?.()
  await asked
  expect(ends).toHaveLength(2)
})
test('work under one key runs in order, also past a failure, and work under another key does not wait for it', async () => {
  const inTurn = onePerKey()
  const order: string[] = []
  const refuse: ((why: Error) => void)[] = []
  const first = inTurn('a', () => new Promise<void>((_, fail) => refuse.push(fail)))
  const second = inTurn('a', () => Promise.resolve(order.push('second')))
  await inTurn('b', () => Promise.resolve(order.push('other')))
  expect(order).toEqual(['other'])
  refuse[0]?.(new Error('refused'))
  await expect(first).rejects.toThrow('refused')
  await expect(second).resolves.toBe(2)
  await expect(inTurn('a', () => Promise.resolve('again'))).resolves.toBe('again')
})
test('the end of one turn does not let the next asker past a turn that still runs', async () => {
  const inTurn = onePerKey()
  const order: string[] = []
  let end: () => void = () => undefined
  const first = inTurn('a', () => Promise.resolve())
  const second = inTurn('a', () => new Promise<void>((go) => (end = go)).then(() => order.push('second')))
  await first
  await Promise.resolve()
  const third = inTurn('a', () => Promise.resolve(order.push('third')))
  await inTurn('b', () => Promise.resolve())
  end()
  await Promise.all([second, third])
  expect(order).toEqual(['second', 'third'])
})
