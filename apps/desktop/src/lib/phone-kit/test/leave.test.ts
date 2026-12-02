import { afterEach, describe, expect, test, vi } from 'vitest'
import { account } from '../../accounts/src/api'
import { prompt } from '../../ui-kit/src/api'
import { leaveAsked } from '../src/leave'

afterEach(() => {
  prompt.dismiss()
  vi.restoreAllMocks()
})
describe('Log out on the Settings page of a phone app', () => {
  test('asks first, as a danger, and leaves the account only once it is confirmed', async () => {
    const left = vi.spyOn(account, 'leave').mockResolvedValue(undefined)
    const back = vi.fn()
    const asked = leaveAsked(back)
    expect([prompt.open, prompt.mode, prompt.danger, prompt.confirmLabel]).toEqual([true, 'confirm', true, 'Log out'])
    expect(left).not.toHaveBeenCalled()
    prompt.submit()
    await asked
    expect(back).toHaveBeenCalledOnce()
    expect(left).toHaveBeenCalledOnce()
  })
  test('stays on the page, still signed in, when the question is dismissed', async () => {
    const left = vi.spyOn(account, 'leave').mockResolvedValue(undefined)
    const back = vi.fn()
    const asked = leaveAsked(back)
    prompt.dismiss()
    await asked
    expect(back).not.toHaveBeenCalled()
    expect(left).not.toHaveBeenCalled()
  })
})
