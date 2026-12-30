import { expect, test, vi } from 'vitest'

const disk = vi.hoisted(() => new Map<string, string>())
vi.mock('../../../platform/src/api', () => ({
  isNative: true,
  invoke: (command: string, { space, id, body }: { space: string; id: string; body: string }) => {
    const at = `${space}/${id}`
    if (command === 'ai_thread_write') disk.set(at, body)
    if (command === 'ai_thread_delete') disk.delete(at)
    const heads = [...disk].filter(([one]) => one.startsWith(`${space}/`)).map(([, one]) => JSON.parse(one) as object)
    return Promise.resolve(command === 'ai_threads_list' ? heads : (disk.get(at) ?? null))
  },
}))
test('the chats of the old app come into the first space, never over one that is there', async () => {
  const { adoptFormer } = await import('./adopted')
  const thread = (id: string, space: string, title: string) => JSON.stringify({ id, space, title })
  disk.set('former/a', thread('a', 'gone', 'old'))
  disk.set('former/b', thread('b', 'gone', 'old'))
  disk.set('home/b', thread('b', 'home', 'now'))
  await adoptFormer('home')
  expect([...disk].sort()).toEqual([
    ['home/a', thread('a', 'home', 'old')],
    ['home/b', thread('b', 'home', 'now')],
  ])
})
