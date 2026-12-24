import { expect, test, vi } from 'vitest'

const left = vi.hoisted(() => ({ times: 0, hides: true }))
vi.mock('../../ui-kit/src/api', () => ({
  fullscreen: {
    get hides() {
      return left.hides
    },
    leave: () => {
      left.times += 1
      return Promise.resolve()
    },
  },
}))
const { answer } = await import('./passed.svelte')
test('Escape in a page gives the screen back', () => {
  answer({ tab: 'web-1', key: 'escape' }, {} as never)
  expect(left.times).toBe(1)
})
test('but not a Mac window full screen with the app still on it, as a browser keeps it there', () => {
  left.hides = false
  answer({ tab: 'web-1', key: 'escape' }, {} as never)
  expect(left.times).toBe(1)
  left.hides = true
})
test('a store page asking to install opens the tab’s extensions, where it is said how that went', async () => {
  const { extensions } = await import('./extensions.svelte')
  const installed: string[] = []
  vi.spyOn(extensions, 'install').mockImplementation((link: string) => {
    installed.push(link)
    return Promise.resolve(false)
  })
  answer({ tab: 'web-2', key: 'install' }, { url: 'https://chromewebstore.google.com/detail/x/abc' } as never)
  await vi.waitFor(() => expect(installed).toEqual(['https://chromewebstore.google.com/detail/x/abc']))
  expect(extensions.shownIn).toBe('web-2')
})
