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
  const target = document.createElement('div')
  const shown = mount(HeardStep, { target, intro: false })
  const picked = target.querySelector('[aria-checked=true]')?.textContent.trim()
  for (const word of words) {
    flushSync()
    const button = [...target.querySelectorAll('button')].find((one) => one.textContent.trim() === word)
    expect(button, word).toBeDefined()
    button?.click()
  }
  void unmount(shown)
  return picked
}
function start() {
  setup.begin(true)
  setup.next('appearance')
}
test('a finished setup counts the one answer it ends with, and none that was skipped or while usage data is off', () => {
  vi.useFakeTimers()
  usageChoice.setHelping(true)
  start()
  press('Search', 'Continue', 'Continue')
  setup.back()
  expect(press('Skip')).toBe('Search')
  setup.finish()
  expect(counted()).toEqual([])
  start()
  press('Search', 'Continue')
  setup.back()
  press('Social media', 'Continue')
  expect(counted()).toEqual([])
  setup.finish()
  expect(counted()).toEqual([['heard-social', 1]])
  usageChoice.setHelping(false)
  start()
  press('Search', 'Continue')
  setup.finish()
  expect(counted()).toEqual([])
  vi.useRealTimers()
})
