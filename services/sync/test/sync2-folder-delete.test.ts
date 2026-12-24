import { expect, test } from 'vitest'
import { type Device, engineSpace } from './engine-kit'
import { signIn } from './harness'

const { at, device, passed } = engineSpace()
const onDisk = (one: Device) =>
  Object.fromEntries([...one.disk.files.entries()].map(([path, words]) => [path.slice(one.root.length + 1), words]))
test('a folder deleted while a new note in it is listed and not pulled goes but for that note and its folder', async () => {
  const a = await device('a', { 'f/one.md': 'one\n', 'f/two.md': 'two\n', 'keep.md': 'keep\n' })
  await passed(a)
  const b = await device('b', {}, { token: await signIn(at.env, 'pictures@example.com'), role: 'owner' })
  await passed(a, b)
  await a.disk.typed(`${a.root}/f/new.md`, 'new from A\n')
  await a.engine.foreign(`${a.root}/f/new.md`)
  await a.engine.created(`${a.root}/f/new.md`, false, 'new from A\n')
  await passed(a)
  const { readFeed } = (await import(
    /* @vite-ignore */ new URL('../../../apps/desktop/src/lib/sync-client/src/pass.ts', import.meta.url).href
  )) as { readFeed: (core: unknown, space: unknown, go: () => boolean) => Promise<unknown> }
  await readFeed(b.engine.core, b.engine.core.spaces.get(at.space), () => true)
  expect(onDisk(b)['f/new.md']).toBeUndefined()
  for (const path of [...b.disk.files.keys()]) {
    if (path.includes('/f/')) await b.disk.remove(path)
  }
  await b.engine.removed(`${b.root}/f`)
  await passed(a, b, a, b, a, b)
  const left = { 'f/new.md': 'new from A\n', 'keep.md': 'keep\n' }
  expect(onDisk(b)).toEqual(left)
  expect(onDisk(a)).toEqual(left)
  const { results } = await at.env.DB.prepare('select path from notes where space_id = ? and deleted = 1 order by path')
    .bind(at.space)
    .all<{ path: string }>()
  expect(results.map((one) => one.path)).toEqual(['f/one.md', 'f/two.md'])
})
