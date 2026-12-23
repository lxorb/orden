import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'
import { draw, type } from '../test/stage.svelte'

const { instructionsKept } = await (await import('../../ai-chat/src/api')).keptInstructions()
const StandingInstructions = (await import('./StandingInstructions.svelte')).default
test('custom instructions kept before, typed here or changed in another window are the ones shown and kept, and Clear takes them away (#2422)', async () => {
  instructionsKept.set('Answer in German.')
  const { target, button } = draw(StandingInstructions)
  await vi.waitFor(() => {
    flushSync()
    expect(target.querySelector('textarea')?.disabled).toBe(false)
  })
  const box = target.querySelector('textarea')
  expect(box?.value).toBe('Answer in German.')
  instructionsKept.set('Answer in English.')
  flushSync()
  expect(box?.value).toBe('Answer in English.')
  box?.dispatchEvent(new FocusEvent('focus'))
  type(box, 'Keep explanations short.')
  box?.dispatchEvent(new FocusEvent('blur'))
  flushSync()
  expect(instructionsKept.text).toBe('Keep explanations short.')
  button('Clear')?.click()
  flushSync()
  expect(instructionsKept.text).toBe('')
  expect(box?.value).toBe('')
  expect(button('Clear')).toBeUndefined()
})
