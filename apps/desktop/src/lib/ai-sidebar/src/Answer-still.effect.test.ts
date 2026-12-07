import { expect, test, vi } from 'vitest'

vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query }))
const { flushSync, mount, unmount } = await import('svelte')
const { default: Answer } = await import('./Answer.svelte')
test('the words of an answer being written stay still for those who ask for less motion', () => {
  const target = document.createElement('div')
  document.body.append(target)
  const drawn = mount(Answer, { target, props: { html: '<p>Herons stand still.</p>', live: true } })
  flushSync()
  expect(target.querySelector('.words.live')?.innerHTML).toBe('<p>Herons stand still.</p>')
  void unmount(drawn)
  target.remove()
})
