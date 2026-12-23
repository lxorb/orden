import { providePort } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'

const { setup } = await import('./setup-state.svelte')
const ImportStep = (await import('./ImportStep.svelte')).default
let finish: () => void = () => undefined
let fail: () => void = () => undefined
const unprovide = providePort('import.bring', {
  here: () => Promise.resolve(new Set(['chrome', 'safari'] as const)),
  browser: () =>
    new Promise((resolve, reject) => {
      finish = () => resolve([])
      fail = () => reject(new Error('The profile is locked'))
    }),
  notes: () => Promise.resolve({ picked: false, trouble: null }),
  shared: () => Promise.resolve(null),
  landShared: () => Promise.resolve(null),
})
afterEach(() => {
  vi.useRealTimers()
  unprovide()
})
test('an import that breaks off can be tried again, and one that ends after Back leaves the setup where it is', async () => {
  vi.useFakeTimers()
  localStorage.clear()
  setup.begin(true)
  await setup.look()
  setup.answer({ browser: 'chrome' })
  while (setup.step !== 'browser') setup.next(setup.step)
  setup.next(setup.step)
  expect(setup.step).toBe('import')
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(ImportStep, { target, intro: false })
  flushSync()
  const press = () => {
    const button = [...target.querySelectorAll('button')].find((one) => one.textContent.trim() === 'Import')
    if (!button) throw new Error('nothing to press')
    button.click()
    flushSync()
  }
  press()
  fail()
  await elapse(1000)
  expect(setup.issues.map((one) => one.text)).toEqual(['The profile is locked'])
  expect(setup.step).toBe('import')
  press()
  setup.back()
  expect(setup.step).toBe('browser')
  finish()
  await elapse(1000)
  expect(setup.step).toBe('browser')
  void unmount(shown)
  target.remove()
})
