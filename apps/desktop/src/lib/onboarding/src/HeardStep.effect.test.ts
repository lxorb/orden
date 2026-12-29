import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const AT_THE_QUESTION = { trail: ['appearance', 'heard'], answers: {}, signedIn: true }
beforeEach(() => {
  vi.resetModules()
  localStorage.setItem('orden:setup', JSON.stringify(AT_THE_QUESTION))
})
afterEach(() => localStorage.clear())
async function setUp(helping = true) {
  const { flushSync, mount, unmount } = await import('svelte')
  const { settle } = await import('../../../../test/effects/settle')
  const { usageChoice } = await import('../../usage/src/api')
  const { loadSetup } = await import('./api')
  usageChoice.setHelping(helping)
  const target = document.body.appendChild(document.createElement('div'))
  const shown = mount((await loadSetup()).default, { target, intro: false })
  await settle()
  const stage = () => target.querySelector('.stage:not([inert])')
  const named = (word: string) =>
    [...(stage()?.querySelectorAll('button') ?? [])].find((one) => one.textContent.trim() === word)
  const press = (...words: string[]) => {
    for (const word of words) {
      expect(named(word), word).toBeDefined()
      named(word)?.click()
      flushSync()
    }
  }
  const counted = () =>
    Object.values(usageChoice.days.value).flatMap((day) =>
      Object.entries(day.onboarding).filter(([step]) => step.startsWith('heard-')),
    )
  return {
    press,
    counted,
    picked: () => stage()?.querySelector('[aria-checked=true]')?.textContent.trim(),
    finish: () => {
      expect(counted()).toEqual([])
      for (let steps = 0; named('Skip') && steps < 9; steps++) press('Skip')
      press('Show me around')
      void unmount(shown)
      target.remove()
    },
  }
}
test('a finished setup counts the one answer it ends with', async () => {
  const { press, finish, counted } = await setUp()
  press('Search', 'Continue', 'Back', 'Social media', 'Continue')
  finish()
  expect(counted()).toEqual([['heard-social', 1]])
})
test('an answer taken back by skipping the question is not counted', async () => {
  const { press, picked, finish, counted } = await setUp()
  press('Search', 'Continue', 'Back')
  expect(picked()).toBe('Search')
  press('Skip')
  finish()
  expect(counted()).toEqual([])
})
test('no answer is counted while usage data is off', async () => {
  const { press, finish, counted } = await setUp(false)
  press('Search', 'Continue')
  finish()
  expect(counted()).toEqual([])
})
