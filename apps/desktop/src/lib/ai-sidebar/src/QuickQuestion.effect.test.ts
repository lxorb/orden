import { expect, test, vi } from 'vitest'
import { draw } from '../test/stage.svelte'

const world = vi.hoisted(() => ({
  followed: [] as (string | null)[],
  hrefs: [] as string[],
  closed: 0,
  take: vi.fn(),
}))
vi.mock('../../ai-chat/src/quick.svelte', () => ({
  quick: {
    open: true,
    ready: true,
    now: { source: 'app', question: '', thread: null, context: null, texts: [], failed: null },
    turns: [
      { role: 'you', text: 'Where do herons nest?' },
      {
        role: 'model',
        text: 'In reeds, says [[Birds]], and [the list](Lists/Nests.md) and [a page](https://example.com).',
      },
    ],
    asked: [] as unknown[],
    trouble: null,
    close: () => world.closed++,
    take: world.take,
  },
}))
vi.mock('../../link-index/src/api', () => ({
  links: {
    reachedOf: (_root: string, { target }: { target: string }) =>
      ['/Birds.md', '/Lists/Nests.md'].find((one) => one.includes(target))?.slice(1) ?? null,
    spaceRead: () => Promise.resolve(),
    version: 0,
  },
}))
vi.mock('../../workspace/src/api', () => ({
  workspace: { activeSpace: { root: '/n' }, spaces: [{ root: '/n', name: 'n' }], rootHolding: () => '/n' },
  followNote: (jump: { path: string | null }) => world.followed.push(jump.path),
  followHref: (href: string) => world.hrefs.push(href),
}))
const QuickQuestion = (await import('./QuickQuestion.svelte')).default
const { quick } = await import('../../ai-chat/src/quick.svelte')
test('a note an answer names opens from the quick question, which closes', async () => {
  const anchors = [...draw(QuickQuestion).target.querySelectorAll<HTMLAnchorElement>('.talk a')]
  expect(anchors.map((one) => one.textContent)).toEqual(['Birds', 'the list', 'a page'])
  for (const one of anchors) one.click()
  await vi.waitFor(() => expect(world.followed).toEqual(['Birds.md', 'Lists/Nests.md']))
  expect(world.hrefs).toEqual(['https://example.com'])
  expect(world.closed).toBe(3)
})
test('what the AI asks is answered in the quick question (lxorb/orden-issues#2026)', () => {
  const question = { words: 'Which nest?', options: ['Reeds'] }
  quick.asked.push({ ask: { id: 'ask_1', thread: 'q', summary: '', question }, part: undefined })
  const { target, button } = draw(QuickQuestion)
  expect(target.textContent).toContain('Which nest?')
  expect(button('Reeds')).toBeDefined()
})
test('a very long paste comes into the quick question as text beside the field', () => {
  const field = draw(QuickQuestion).target.querySelector('textarea')
  const pasted = (text: string) => {
    const event = new Event('paste', { bubbles: true, cancelable: true })
    const clipboardData = { files: [], getData: (kind: string) => (kind === 'text/plain' ? text : '') }
    field?.dispatchEvent(Object.assign(event, { clipboardData }))
    return event.defaultPrevented
  }
  const long = 'The heron stands still in the shallows. '.repeat(3_000)
  expect(pasted(long)).toBe(true)
  expect(pasted('a short line')).toBe(false)
  expect(world.take.mock.calls).toEqual([['Text', long]])
  pasted('x'.repeat(2_000_001))
  expect(world.take).toHaveBeenCalledOnce()
  expect(quick.now.failed).toContain('up to 2 MB')
})
