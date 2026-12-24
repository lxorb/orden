import { expect, test, vi } from 'vitest'

const OLD = '/c/OLD/Documents'
const NEW = '/c/NEW/Documents'
const recorded = vi.hoisted(() => vi.fn(() => Promise.resolve({})))
vi.mock('../../platform/src/api', async (real) => ({
  ...(await real<object>()),
  recorded,
  onDisk: () => Promise.resolve('unread'),
}))
const { finishMoves, moveBegins } = await import('./moves')
const { settleRoot } = await import('./moved')

test('a rename begins only once the move that is owed is recorded', async () => {
  const begun = vi.fn(() => Promise.resolve())
  recorded.mockRejectedValueOnce(new Error('no table'))
  await expect(moveBegins({ from: '/s/a.md', to: '/s/b.md', kind: 'file' }, begun)).rejects.toThrow('no table')
  expect(begun).not.toHaveBeenCalled()
  expect(localStorage.getItem('orden:moving')).toBeNull()
})
test('a move of the spaces folder is finished by the next start, though the old folder cannot be asked', async () => {
  localStorage.setItem('orden:spaces-root', OLD)
  expect(settleRoot(NEW, [`${OLD}/Notes`], [`${NEW}/Notes`])).toBe(OLD)
  const done: string[] = []
  await finishMoves(({ from, to }) => Promise.resolve(void done.push(`${from} ${to}`)))
  expect(done).toEqual([`${OLD} ${NEW}`])
})
