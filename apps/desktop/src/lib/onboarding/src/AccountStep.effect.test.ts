import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'

const { account } = await import('../../accounts/src/api')
const { theme } = await import('../../theme/src/api')
const { gate } = await import('./api')
const { setup } = await import('./setup-state.svelte')
const AccountStep = (await import('./AccountStep.svelte')).default
const AppearanceStep = (await import('./AppearanceStep.svelte')).default
const checks = account.form.verify.bind(account.form)
let close: () => void = () => undefined
beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  close()
  vi.useRealTimers()
  document.body.innerHTML = ''
  account.form.verify = checks
  account.form.step = 'email'
  gate.showing = false
  localStorage.clear()
})
function shown(draw: (target: HTMLElement) => ReturnType<typeof mount>) {
  const target = document.body.appendChild(document.createElement('div'))
  const made = draw(target)
  close = () => {
    close = () => undefined
    void unmount(made)
  }
  flushSync()
  return target
}
function press(target: HTMLElement, label: string) {
  const button = [...target.querySelectorAll('button')].find((one) => one.textContent.trim() === label)
  if (!button) throw new Error(`no button ${label}`)
  button.click()
  flushSync()
}
describe('the log in during setup', () => {
  function atCode(props: { phone?: string } = {}) {
    setup.begin(false)
    account.form.email = 'me@example.com'
    account.form.step = 'code'
    return shown((target) => mount(AccountStep, { target, props }))
  }
  function entering(answer: () => Promise<boolean>, props: { phone?: string } = {}) {
    account.form.verify = answer
    const target = atCode(props)
    const first = target.querySelector<HTMLInputElement>('.digits input')!
    first.value = '123456'
    first.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    return first
  }
  test('goes back from the code to the email, to put a mistyped address right', () => {
    const target = atCode()
    press(target, 'Back')
    expect(account.form.step).toBe('email')
    expect(target.querySelector('input[type="email"]')).not.toBeNull()
    expect(setup.step).toBe('account')
  })
  test('moves setup on only while its step is still shown', async () => {
    entering(() => Promise.resolve(true))
    await elapse(0)
    const at = setup.step
    close()
    await elapse(2000)
    expect(setup.step).toBe(at)
  })
  test('on a phone app opens the app, with none of the steps a computer goes on to (#2286)', async () => {
    entering(() => Promise.resolve(true), { phone: 'Orden Notes' })
    await elapse(2000)
    expect(gate.showing).toBe(false)
    expect(localStorage.getItem('orden:setup')).toBe('"done"')
  })
  test('clears the boxes of a code that cannot be checked, to type it again', async () => {
    const first = entering(() => Promise.reject(new Error('offline')))
    await elapse(2000)
    flushSync()
    expect(first.isConnected).toBe(true)
    expect(first.value).toBe('')
  })
})
describe('the appearance question', () => {
  function asked() {
    theme.setScheme('system')
    setup.begin(true)
    return shown((target) => mount(AppearanceStep, { target }))
  }
  test('moves nothing on a second Enter, so the next question is not skipped', () => {
    asked()
    for (let enter = 0; enter < 2; enter++) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
      expect(setup.step).toBe('heard')
    }
  })
  test('skipped, keeps a look the account brought while it was shown', () => {
    const target = asked()
    theme.setScheme('dark')
    press(target, 'Skip')
    expect(theme.scheme).toBe('dark')
    expect(setup.step).toBe('heard')
  })
  test('skipped after picking a look, puts back the one from before', () => {
    const target = asked()
    press(target, 'Dark')
    expect(theme.scheme).toBe('dark')
    press(target, 'Skip')
    expect(theme.scheme).toBe('system')
  })
})
