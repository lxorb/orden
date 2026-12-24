import { describe, expect, test } from 'vitest'
import { stillWriting, written } from '../../parting/src/api'
import { FileActions, type OutsideStep } from './undo.svelte'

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
describe("a file explorer's change outside the spaces (#1164)", () => {
  const said = (...steps: OutsideStep[]) => {
    const actions = new FileActions()
    actions.record(...steps.map((step) => ({ kind: 'outside' as const, ...step })))
    return actions.label
  }
  test('is told by the change it is, not by what it replaced', () => {
    const ticket = { path: '/a/b.txt', back: '/t', at: 1 }
    const moved: OutsideStep = { op: 'moved', from: '/x/b.txt', to: '/a/b.txt' }
    expect(said({ op: 'replaced', ticket }, moved)).toBe('Undo moving b.txt')
    expect(said({ op: 'replaced', ticket }, moved, moved)).toBe('Undo the move')
    expect(said({ op: 'moved', from: '/a/a.txt', to: '/a/b.txt' })).toBe('Undo renaming b.txt')
    expect(said({ op: 'trashed', ticket }, { op: 'trashed', ticket })).toBe('Undo the deletion')
  })
  test('can be done again', () => {
    const actions = new FileActions()
    actions.record({ kind: 'outside', op: 'made', path: '/a/New folder' })
    actions.drop()
    expect(actions.canRedo).toBe(true)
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
