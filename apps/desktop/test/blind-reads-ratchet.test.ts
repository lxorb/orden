import { expect, test } from 'vitest'
import { explain, held } from '../../../scripts/ratchet'
import { blind } from '../../../scripts/ratchets/blind-reads'

test('no read outside sync and the platform look takes a failed read for an empty note more often than its baseline', async () => {
  expect(explain('blind-reads', await held('blind-reads'))).toBe('')
})

test('a read that takes failure for nothing is counted, however it is written', () => {
  expect(blind(`invoke<string>('read_note', { path }).catch(() => null)`)).toBe(1)
  expect(blind(`crate<string>('read_note', { path: joinPath(a, b) }).catch(() => '')`)).toBe(1)
  expect(blind(`invoke('read_note', { path })\n    .catch(() => undefined)`)).toBe(1)
  expect(blind(`(await invoke<string>('read_note', { path })) ?? ''`)).toBe(1)
  expect(blind(`invoke<string>('read_note', {\n    path: joinPath(root, now),\n  }).catch(() => null)`)).toBe(1)
  expect(blind(`(await readText(joinPath(a, b))) ?? ''`)).toBe(1)
})

test('a read that lets its failure through is not counted', () => {
  expect(blind(`await invoke<string>('read_note', { path })`)).toBe(0)
  expect(blind(`invoke<string>('read_note', { path }).catch((error) => fail(error))`)).toBe(0)
  expect(blind(`await look(path)`)).toBe(0)
  expect(blind(`const a = await invoke('read_note', { path })\nconst b = await other().catch(() => null)`)).toBe(0)
  expect(blind(`(await readText(path)) ?? fallback`)).toBe(0)
})
