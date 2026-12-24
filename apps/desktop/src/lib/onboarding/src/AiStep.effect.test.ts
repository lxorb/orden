import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import type { invoke } from '../../platform/src/api'

const answers: ((models: { id: string }[]) => void)[] = []
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  isDesktop: true,
  invoke: ((command: string) =>
    Promise.resolve(
      command === 'ai_cli_status' ? { program: 'gemini', out: '', err: '', code: 1 } : null,
    )) as typeof invoke,
}))
vi.mock('../../ai-providers/src/api', async (original) => {
  const real = await original<typeof import('../../ai-providers/src/api')>()
  return {
    ...real,
    writeKey: () => Promise.resolve(),
    listModels: () => new Promise((answer) => answers.push(answer)),
    localCli: { ...real.localCli, signIn: () => Promise.resolve(true) },
    chatgptPlan: () => Promise.resolve({ signInToPlan: () => Promise.reject(new Error('offline')) }),
  }
})
const { ai } = await import('../../ai-providers/src/api')
const { loadSetup } = await import('./api')
test('a key is connected once however often it is sent, and a sign-in that breaks off or is given up can be tried again', async () => {
  vi.useFakeTimers()
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  localStorage.setItem('orden:setup', JSON.stringify({ step: 'ai', answers: { code: 'yes' }, trail: ['ai'] }))
  const Setup = (await loadSetup()).default
  const target = document.createElement('div')
  document.body.append(target)
  const shown = mount(Setup, { target, intro: false })
  await elapse(0)
  const button = (label: string) =>
    [...target.querySelectorAll('button')].find((one) => one.textContent.trim() === label)
  button('Use an API key')?.click()
  flushSync()
  const field = target.querySelector<HTMLInputElement>('input[type="password"]')
  if (!field?.form) throw new Error('no field for the key')
  field.value = `sk-ant-${'a'.repeat(30)}`
  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.form.requestSubmit()
  field.form.requestSubmit()
  await elapse(1000)
  expect([ai.accounts.length, answers.length]).toEqual([1, 1])
  answers[0]?.([{ id: 'model' }])
  await elapse(0)
  expect(button('Continue')?.disabled).toBe(false)
  const signIn = button('Sign in')
  signIn?.click()
  await elapse(0)
  expect(target.querySelector('[role="alert"]')?.textContent).toBe('offline')
  expect(signIn?.disabled).toBe(false)
  const inTerminal = [...target.querySelectorAll('button')].filter((one) => one.textContent.trim() === 'Sign in').at(-1)
  inTerminal?.click()
  await elapse(4000)
  expect(inTerminal?.disabled).toBe(true)
  vi.setSystemTime(Date.now() + 5 * 60_000)
  for (let second = 0; second < 15; second++) await elapse(1000)
  expect(inTerminal?.disabled).toBe(false)
  vi.useRealTimers()
  void unmount(shown)
  target.remove()
})
