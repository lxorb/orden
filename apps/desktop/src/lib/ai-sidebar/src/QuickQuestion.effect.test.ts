import { expect, test, vi } from 'vitest'
import { draw } from '../test/stage.svelte'

const world = vi.hoisted(() => ({
  followed: [] as (string | null)[],
  hrefs: [] as string[],
  closed: 0,
  take: vi.fn(),
  refuse: vi.fn(),
}))
vi.mock('../../ai-chat/src/quick.svelte', () => ({
  side: { open: false, of: null },
  quick: {
    open: true,
    ready: true,
    question: '',
    turns: [
      { role: 'you', text: 'Where do herons nest?' },
      {
        role: 'model',
        text: 'In reeds, says [[Birds]], and [the list](Lists/Nests.md) and [a page](https://example.com).',
      },
    ],
    running: false,
    asked: [] as unknown[],
    thread: null,
    trouble: null,
    context: null,
    texts: [],
    close: () => world.closed++,
    take: world.take,
    refuse: world.refuse,
  },
}))
vi.mock('../../link-index/src/api', async (original) => ({
  ...(await original<typeof import('../../link-index/src/api')>()),
  links: {
    targetOf: (_from: string | null, link: { target: string }) => (link.target === 'Birds' ? 'Birds.md' : null),
    index: () => [],
    version: 0,
  },
}))
vi.mock('../../workspace/src/api', async (original) => ({
  ...(await original<typeof import('../../workspace/src/api')>()),
  followNote: (jump: { path: string | null }) => world.followed.push(jump.path),
  followHref: (href: string) => world.hrefs.push(href),
}))
const QuickQuestion = (await import('./QuickQuestion.svelte')).default
const { quick } = await import('../../ai-chat/src/quick.svelte')
test('a note an answer names opens from the quick question, which closes', () => {
  const anchors = [...draw(QuickQuestion).target.querySelectorAll<HTMLAnchorElement>('.talk a')]
  expect(anchors.map((one) => one.textContent)).toEqual(['Birds', 'the list', 'a page'])
  for (const one of anchors) one.click()
  expect(world.followed).toEqual(['Birds.md', 'Lists/Nests.md'])
  expect(world.hrefs).toEqual(['https://example.com'])
  expect(world.closed).toBe(3)
})
test('what the AI asks is answered in the quick question (lxorb/orden-issues#2026)', () => {
  const questions = [{ question: 'Which nest?', header: '', options: [{ label: 'Reeds', description: '' }] }]
  const result = { text: '', images: [], error: false, approval: 'ask_1', questions }
  quick.asked.push({ kind: 'tool', id: 'c1', verb: 'ask_reader', args: {}, state: 'asking', result })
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
  expect(world.refuse).toHaveBeenCalledOnce()
})
