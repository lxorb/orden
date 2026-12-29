import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { usageChoice } from '../../usage/src/api'

const { setup } = await import('./setup-state.svelte')
const HeardStep = (await import('./HeardStep.svelte')).default
const counted = () =>
  Object.values(usageChoice.days.value).flatMap((day) =>
    Object.entries(day.onboarding).filter(([step]) => step.startsWith('heard-')),
  )
function press(...words: string[]) {
  setup.begin(true)
  setup.next('appearance')
  const target = document.createElement('div')
  const shown = mount(HeardStep, { target, intro: false })
  for (const word of words) {
    flushSync()
    const button = [...target.querySelectorAll('button')].find((one) => one.textContent.trim() === word)
    expect(button, word).toBeDefined()
    button?.click()
  }
  void unmount(shown)
}
test('the answer is counted once, a skipped question is not, and nothing is where usage data is off', () => {
  vi.useFakeTimers()
  usageChoice.setHelping(true)
  press('Search', 'Skip')
  expect(counted()).toEqual([])
  press('Search', 'Social media', 'Continue', 'Continue')
  expect(counted()).toEqual([['heard-social', 1]])
  usageChoice.setHelping(false)
  press('Search', 'Continue')
  expect(counted()).toEqual([])
  vi.useRealTimers()
})
