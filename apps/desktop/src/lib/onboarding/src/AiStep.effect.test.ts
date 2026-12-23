import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import type { Connecting } from './connect'

const asked: ((said: Connecting) => void)[] = []
const connecting = vi.fn(() => new Promise<Connecting>((resolve) => asked.push(resolve)))
vi.mock('./connect', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./connect')>()),
  signInKind: () => 'chatgpt',
  signInWith: () => Promise.reject(new Error('offline')),
  connectKey: connecting,
}))
const AiStep = (await import('./AiStep.svelte')).default
test('a key is connected once however often it is sent, and a sign-in that breaks off can be tried again', async () => {
  vi.useFakeTimers()
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(AiStep, { target, intro: false })
  flushSync()
  const button = (label: string) =>
    [...target.querySelectorAll('button')].find((one) => one.textContent.trim() === label)
  button('Use an API key')?.click()
  flushSync()
  const field = target.querySelector<HTMLInputElement>('input[type="password"]')
  if (!field?.form) throw new Error('no field for the key')
  field.value = `sk-${'a'.repeat(30)}`
  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.form.requestSubmit()
  field.form.requestSubmit()
  await elapse(1000)
  expect(connecting).toHaveBeenCalledTimes(1)
  asked[0]?.({ state: 'in', id: 'one' })
  await elapse(0)
  expect(button('Continue')?.disabled).toBe(false)
  vi.useRealTimers()
  const signIn = button('Sign in')
  signIn?.click()
  await vi.waitFor(() => expect(target.querySelector('[role="alert"]')?.textContent).toBe('offline'))
  expect(signIn?.disabled).toBe(false)
  void unmount(shown)
  target.remove()
})
