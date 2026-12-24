import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

const KEY = 'orden:setup'
vi.stubGlobal('localStorage', memoryStorage())
async function relaunched() {
  vi.resetModules()
  const [{ gate }, { setup }] = await Promise.all([import('./gate.svelte'), import('./setup-state.svelte')])
  gate.restore()
  if (gate.showing) setup.resume()
  return { gate, setup }
}
beforeEach(() => localStorage.clear())
describe('the first-launch setup', () => {
  test('opens where one is owed, at the log in or past it when signed in, and is over for good once finished', async () => {
    const { gate, setup } = await relaunched()
    gate.open()
    expect(gate.showing).toBe(false)
    gate.owe()
    gate.open()
    setup.resume()
    expect([gate.showing, setup.step]).toEqual([true, 'account'])
    localStorage.clear()
    const signed = await relaunched()
    signed.setup.begin(true)
    expect(signed.setup.step).toBe('appearance')
    signed.setup.finish()
    const again = await relaunched()
    again.gate.owe()
    again.gate.open()
    expect(again.gate.showing).toBe(false)
  })
  test('comes back at the step it was left on, with its answers, and goes back the way it came', async () => {
    const { setup } = await relaunched()
    setup.begin(true)
    setup.next('appearance')
    setup.next('heard')
    setup.answer({ code: 'no' })
    const again = await relaunched()
    expect(again.gate.showing).toBe(true)
    expect([again.setup.step, again.setup.answers.code]).toEqual(['browser', 'no'])
    again.setup.back()
    expect(again.setup.step).toBe('heard')
    again.setup.next('browser')
    expect(again.setup.step).toBe('heard')
    again.setup.back()
    expect([again.setup.step, again.setup.canGoBack]).toEqual(['appearance', false])
  })
  test('never goes back to the log in once signed in, opened again or not', async () => {
    const { setup } = await relaunched()
    setup.begin(false)
    setup.signedIn = true
    setup.next('account')
    expect(setup.canGoBack).toBe(false)
    expect((await relaunched()).setup.canGoBack).toBe(false)
  })
  test('begins again from a record it cannot read, instead of standing on no step', async () => {
    localStorage.setItem(KEY, JSON.stringify({ trail: ['nowhere'], answers: 4 }))
    const { gate, setup } = await relaunched()
    expect([gate.showing, setup.step]).toEqual([true, 'account'])
    setup.next('account')
    expect((await relaunched()).setup.step).toBe('appearance')
  })
  test('shows around once, and only finishes where the account has seen the tour', async () => {
    const { setup: first } = await relaunched()
    const [{ gate }, { modes }] = await Promise.all([import('./api'), import('../../modes/src/api')])
    first.begin(true)
    first.showAround()
    expect(gate.guiding).toBe(true)
    expect(modes.tourSeen).toBe(true)
    gate.guiding = false
    first.showAround()
    expect(gate.guiding).toBe(false)
    expect(localStorage.getItem(KEY)).toBe(JSON.stringify('done'))
  })
})
test('another browser chosen on a way back leaves nothing of the first one behind', async () => {
  vi.resetModules()
  const { applyPreset, currentSettings } = await import('./setup-state.svelte')
  const was = currentSettings()
  applyPreset({ iconTabs: !was.iconTabs, byUse: !was.byUse })
  applyPreset({ fitTabs: !was.fitTabs })
  expect(currentSettings()).toEqual({ ...was, fitTabs: !was.fitTabs })
  applyPreset(null)
  expect(currentSettings()).toEqual(was)
})
describe('the answer to whether one writes code', () => {
  const OFF = ['terminal', 'remote', 'online']
  async function answering() {
    const { setup } = await relaunched()
    const [{ modes }, { hiddenKinds }] = await Promise.all([
      import('../../modes/src/api'),
      import('../../gates/src/api'),
    ])
    return { setup, holds: () => [setup.answers.code, hiddenKinds.hidden, modes.quietMarks] }
  }
  test('turns the terminals on or off each time, and says only the first time how marks are written', async () => {
    const { setup, holds } = await answering()
    setup.linux = false
    setup.begin(true)
    setup.code(false)
    expect(holds()).toEqual(['no', OFF, true])
    setup.code(true)
    expect(holds()).toEqual(['yes', [], true])
  })
  test('is yes on Linux without being asked, also where an older Orden left the setup before the question', async () => {
    const { setup, holds } = await answering()
    setup.code(false)
    setup.linux = true
    setup.begin(true, { browser: null, notes: null, code: null }, ['heard'])
    expect(holds()).toEqual(['yes', [], false])
  })
})
