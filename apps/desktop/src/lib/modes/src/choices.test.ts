import { expect, test, vi } from 'vitest'

const asked = vi.hoisted((): string[] => [])
vi.mock('../../platform/src/api', () => ({
  isDesktop: true,
  isNative: true,
  invoke: (command: string) => {
    asked.push(command)
    return Promise.resolve(command === 'has_pandoc' ? true : '{}')
  },
}))
test('a start runs no program to know its choices: pandoc is looked for when that is asked', async () => {
  const { choices } = await import('./api')
  choices.restore()
  await vi.waitFor(() => expect(asked).toEqual(['read_snippets']))
  expect(choices.pandoc).toBe(false)
  await choices.findPandoc()
  expect(asked).toEqual(['read_snippets', 'has_pandoc'])
  expect(choices.pandoc).toBe(true)
})
