import { expect, test, vi } from 'vitest'
import { draw } from '../test/stage.svelte'

const world = vi.hoisted(() => ({
  followed: [] as (string | null)[],
  hrefs: [] as string[],
  closed: 0,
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
