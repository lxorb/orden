import { beforeEach, expect, test, vi } from 'vitest'

const sent = vi.hoisted(() => [] as string[])
vi.mock('./commands', async (original) => ({
  ...(await original<object>()),
  listFolder: (path: string) => Promise.resolve({ path, cut: false, entries: [] }),
  clashesIn: () => Promise.resolve([]),
  transfer: (_job: string, sources: string[], folder: string) => {
    sent.push(`${sources.join(',')} -> ${folder}`)
    return Promise.resolve({
      done: sources.map((from) => ({ from, to: `${from} copy` })),
      replaced: [],
      skipped: [],
      failed: [],
      cancelled: false,
    })
  },
}))
vi.mock('./open', () => ({ inASpace: () => false }))
const asked: string[] = []
vi.mock('../../ui-kit/src/prompt.svelte', () => ({
  prompt: {
    confirmTicking: (question: { title: string }) => {
      asked.push(question.title)
      return Promise.resolve({ ticked: false })
    },
  },
}))
const { duplicate } = await import('./changes')
beforeEach(() => {
  sent.length = 0
  asked.length = 0
})
const view = (search: boolean) =>
  ({
    listing: { path: '/home/me', own: false, entries: [], refused: [] },
    search: search ? { root: '/home/me' } : null,
    reload: () => Promise.resolve(),
    tell: vi.fn(),
  }) as never
test('a file found below is duplicated beside itself, not into the folder searched', async () => {
  await duplicate(view(true), [
    '/home/me/letters/bank.txt',
    '/home/me/letters/rent.txt',
    '/home/me/old/bank.txt',
    '/home/me/top.txt',
  ])
  expect(sent).toEqual([
    '/home/me/letters/bank.txt,/home/me/letters/rent.txt -> /home/me/letters',
    '/home/me/old/bank.txt -> /home/me/old',
    '/home/me/top.txt -> /home/me',
  ])
  expect(asked).toEqual(['Duplicate 4 files?'])
})
test('a file in the folder shown is duplicated into it', async () => {
  await duplicate(view(false), ['/home/me/a.txt', '/home/me/b.txt'])
  expect(sent).toEqual(['/home/me/a.txt,/home/me/b.txt -> /home/me'])
})
