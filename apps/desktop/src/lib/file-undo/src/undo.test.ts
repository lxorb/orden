import { describe, expect, test } from 'vitest'
import { stillWriting, written } from '../../parting/src/api'
import { FileActions } from './undo.svelte'

function gesture() {
  let end: (() => void) | undefined
  const until = new Promise<void>((go) => (end = go))
  return { until, end: () => end?.() }
}
describe('an undo asked for while a gesture is under way (lxorb/orden-issues#1957)', () => {
  test('waits its turn behind every gesture before it, and never runs inside one', async () => {
    const actions = new FileActions()
    const first = gesture()
    const second = gesture()
    const order: string[] = []
    const one = actions.batch(async () => {
      await first.until
      order.push('first')
    })
    const two = actions.batch(async () => {
      await second.until
      order.push('second')
    })
    const undo = actions.turn(async () => void order.push('undo'))
    first.end()
    await one
    await Promise.resolve()
    expect(order).toEqual(['first'])
    second.end()
    await Promise.all([two, undo])
    expect(order).toEqual(['first', 'second', 'undo'])
  })
  test('asked inside an open gesture still waits for it to end', async () => {
    const actions = new FileActions()
    const open = gesture()
    const order: string[] = []
    let undo: Promise<void> = Promise.resolve()
    const batch = actions.batch(async () => {
      undo = actions.turn(async () => void order.push('undo'))
      await open.until
      order.push('gesture')
    })
    await Promise.resolve()
    open.end()
    await batch
    await undo
    expect(order).toEqual(['gesture', 'undo'])
  })
})
test('the quit waits for a whole step, also between two of its writes', async () => {
  let go: () => void = () => undefined
  const over = new FileActions().step(() => new Promise<void>((resolve) => (go = resolve)))
  await Promise.resolve()
  expect(stillWriting()).toBe(true)
  go()
  await Promise.all([over, written()])
  expect(stillWriting()).toBe(false)
})
