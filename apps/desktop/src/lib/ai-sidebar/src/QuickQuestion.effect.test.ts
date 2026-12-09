import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  followed: [] as { path: string | null; target: string }[],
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
    ask: () => undefined,
    stop: () => undefined,
    drop: () => undefined,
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
  followNote: (jump: { path: string | null; target: string }) => world.followed.push(jump),
  followHref: (href: string) => world.hrefs.push(href),
}))
const QuickQuestion = (await import('./QuickQuestion.svelte')).default
const { quick } = await import('../../ai-chat/src/quick.svelte')
test('a note an answer names opens from the quick question, as from the side chat', () => {
  const target = document.createElement('div')
  document.body.append(target)
  const drawn = mount(QuickQuestion, { target, props: {} })
  flushSync()
  const anchors = [...target.querySelectorAll<HTMLAnchorElement>('.talk a')]
  expect(anchors.map((one) => one.textContent)).toEqual(['Birds', 'the list', 'a page'])
  for (const one of anchors) one.click()
  expect(world.followed.map((one) => one.path)).toEqual(['Birds.md', 'Lists/Nests.md'])
  expect(world.hrefs).toEqual(['https://example.com'])
  expect(world.closed).toBe(3)
  void unmount(drawn)
  target.remove()
})
test('what the AI asks is answered in the quick question (lxorb/orden-issues#2026)', () => {
  const questions = [{ question: 'Which nest?', header: '', options: [{ label: 'Reeds', description: '' }] }]
  const result = { text: '', images: [], error: false, approval: 'ask_1', questions }
  quick.asked.push({ kind: 'tool', id: 'c1', verb: 'ask_reader', args: {}, state: 'asking', result })
  const target = document.createElement('div')
  document.body.append(target)
  const drawn = mount(QuickQuestion, { target, props: {} })
  flushSync()
  expect(target.textContent).toContain('Which nest?')
  expect([...target.querySelectorAll('button')].some((one) => one.textContent.includes('Reeds'))).toBe(true)
  void unmount(drawn)
  target.remove()
  quick.asked.length = 0
})
