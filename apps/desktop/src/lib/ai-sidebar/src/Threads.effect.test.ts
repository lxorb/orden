import { flushSync } from 'svelte'
import { describe, expect, test, vi } from 'vitest'
import { draw, listed, panel, press } from '../test/stage.svelte'

vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
const Threads = (await import('./Threads.svelte')).default
function rail() {
  const { target, texts } = draw(Threads, { rail: true })
  return { target, lit: () => texts('.row.lit'), field: target.querySelector('input') }
}
describe('the chats beside a chat (#2413)', () => {
  test('light no row of their own, only the one the pointer is over, and none once it leaves the list', () => {
    panel.heads = [listed('Gey', 3), listed('Garden', 2)]
    panel.head = { id: 'fresh' }
    const { target, lit } = rail()
    expect(lit()).toEqual([])
    expect(target.querySelectorAll('.row.open')).toHaveLength(0)
    target.querySelectorAll('.row')[1]?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true }))
    flushSync()
    expect(lit()).toHaveLength(1)
    target.querySelector('.list')?.dispatchEvent(new PointerEvent('pointerleave'))
    flushSync()
    expect(lit()).toEqual([])
  })
  test('are walked by the arrow keys, and Enter opens the lit one though another moved above it, and nothing once it is gone', () => {
    panel.heads = [listed('Gey', 3), listed('Garden', 2), listed('Herons', 1)]
    const { lit, field } = rail()
    press(field, 'Enter')
    expect(panel.openThread).toHaveBeenLastCalledWith('Gey')
    press(field, 'ArrowDown')
    expect(lit()[0]).toContain('Gey')
    press(field, 'ArrowDown')
    panel.heads = [listed('Herons', 4), listed('Gey', 3), listed('Garden', 2)]
    flushSync()
    press(field, 'Enter')
    expect(panel.openThread).toHaveBeenLastCalledWith('Garden')
    panel.heads = [listed('Herons', 4), listed('Gey', 3)]
    flushSync()
    press(field, 'Enter')
    expect(panel.openThread).toHaveBeenCalledTimes(2)
  })
})
