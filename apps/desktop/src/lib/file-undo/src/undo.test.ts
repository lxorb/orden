import { describe, expect, test } from 'vitest'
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
describe("a file explorer's change outside the spaces (#1164)", () => {
  const said = (steps: Parameters<FileActions['record']>[0]) => {
    const actions = new FileActions()
    actions.record(steps)
    return actions.label
  }
  test('is told by the change it is, not by what it replaced', () => {
    const ticket = { path: '/a/b.txt', back: '/t', at: 1 }
    expect(
      said({
        kind: 'outside',
        steps: [
          { op: 'replaced', tickets: [ticket] },
          { op: 'moved', pairs: [{ from: '/x/b.txt', to: '/a/b.txt' }] },
        ],
      }),
    ).toBe('Undo moving b.txt')
    expect(
      said({
        kind: 'outside',
        steps: [{ op: 'moved', pairs: [{ from: '/a/a.txt', to: '/a/b.txt' }] }],
      }),
    ).toBe('Undo renaming b.txt')
    expect(said({ kind: 'outside', steps: [{ op: 'trashed', tickets: [ticket, ticket] }] })).toBe('Undo the deletion')
  })
  test('can be done again', () => {
    const actions = new FileActions()
    actions.record({ kind: 'outside', steps: [{ op: 'made', path: '/a/New folder' }] })
    actions.drop()
    expect(actions.canRedo).toBe(true)
  })
})
