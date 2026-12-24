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
describe('the answer to whether one writes code', () => {
  async function answering() {
    vi.resetModules()
    const [{ settleCoding }, { modes }, { hiddenKinds }] = await Promise.all([
      import('./setup-state.svelte'),
      import('../../modes/src/api'),
      import('../../gates/src/api'),
    ])
    return { settleCoding, modes, hiddenKinds }
  }
  test('no turns the terminals off in the note types, and writes the way Notion does', async () => {
    const { settleCoding, modes, hiddenKinds } = await answering()
    await settleCoding(false, true)
    expect(hiddenKinds.hidden).toEqual(['terminal', 'remote', 'online'])
    expect(modes.quietMarks).toBe(true)
  })
  test('yes keeps them, and the marks under the caret as Obsidian does', async () => {
    const { settleCoding, modes, hiddenKinds } = await answering()
    await settleCoding(true, true)
    expect(hiddenKinds.hidden).toEqual([])
    expect(modes.quietMarks).toBe(false)
  })
  test('changed afterwards, turns the terminals over and leaves the marks to their own switch', async () => {
    const { settleCoding, modes, hiddenKinds } = await answering()
    await settleCoding(true, true)
    await settleCoding(false, false)
    expect(hiddenKinds.hidden).toEqual(['terminal', 'remote', 'online'])
    expect(modes.quietMarks).toBe(false)
    await settleCoding(true, false)
    expect(hiddenKinds.hidden).toEqual([])
  })
})
describe('the setup on Linux', () => {
  async function opened(linux: boolean) {
    vi.resetModules()
    const [{ setup }, { modes }, { hiddenKinds }] = await Promise.all([
      import('./setup-state.svelte'),
      import('../../modes/src/api'),
      import('../../gates/src/api'),
    ])
    hiddenKinds.change(() => ['terminal', 'remote', 'online'])
    modes.set('quietMarks', true)
    setup.linux = linux
    setup.begin(true)
    const walked = [setup.step]
    while (setup.step !== 'welcome') {
      setup.next(setup.step)
      walked.push(setup.step)
    }
    return { setup, modes, hiddenKinds, walked }
  }
  test('answers yes for people, with everything a yes turns on, and does not ask', async () => {
    const { setup, modes, hiddenKinds, walked } = await opened(true)
    expect(walked).not.toContain('code')
    expect(setup.answers.code).toBe('yes')
    await vi.waitFor(() => expect(hiddenKinds.hidden).toEqual([]))
    expect(modes.quietMarks).toBe(false)
  })
  test('still asks everywhere else, and turns nothing on before the answer', async () => {
    const { setup, hiddenKinds, walked } = await opened(false)
    expect(walked).toContain('code')
    expect(setup.answers.code).toBeNull()
    expect(hiddenKinds.hidden).toEqual(['terminal', 'remote', 'online'])
  })
  test('takes yes for a setup an older Orden left open before the question', async () => {
    localStorage.setItem(KEY, JSON.stringify({ trail: ['heard'], answers: {} }))
    vi.resetModules()
    const [{ gate }, { setup }] = await Promise.all([import('./gate.svelte'), import('./setup-state.svelte')])
    setup.linux = true
    gate.restore()
    setup.resume()
    expect(setup.answers.code).toBe('yes')
  })
})
