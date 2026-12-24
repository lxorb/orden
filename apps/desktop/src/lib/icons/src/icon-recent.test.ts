import { describe, expect, test, vi } from 'vitest'

const launch = async () => {
  vi.resetModules()
  return (await import('./icon-recent.svelte')).iconRecent
}
describe('what the picker remembers', () => {
  test('is the icons last chosen, newest first, after a launch', async () => {
    const recent = await launch()
    recent.add('rocket')
    recent.add('🚀')
    recent.add('rocket')
    expect((await launch()).list).toEqual(['rocket', '🚀'])
  })
  test('and the ones another window chose since', async () => {
    const [here, there] = [await launch(), await launch()]
    here.add('rocket')
    there.add('🚀')
    here.add('star')
    expect((await launch()).list).toEqual(['star', '🚀', 'rocket'])
  })
  test('and not the tab it was left on, whose key goes at the first launch', async () => {
    localStorage.setItem('orden:icon-set', 'emoji')
    await launch()
    expect(localStorage.getItem('orden:icon-set') !== null).toBe(false)
  })
})
