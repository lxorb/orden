import { beforeEach, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  word: '',
  written: [] as unknown[],
  said: undefined as ((json: string) => void) | undefined,
  listen: vi.fn(() => true),
}))
type View = Parameters<typeof toggleInNote>[0]
const view = (name: string, readOnly: boolean) => ({ name, state: { readOnly } }) as unknown as View
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  frameWord: () => Promise.resolve(world.word),
  method: (name: string) => (name === 'listen' ? world.listen : undefined),
  answer: (_name: string, said?: (json: string) => void) => (world.said = said),
}))
vi.mock('@orden/editor', async (original) => ({
  ...(await original<typeof import('@orden/editor')>()),
  later: (into: unknown) => () => world.written.push(into),
}))
vi.mock('../../panes/src/api', async (original) => ({
  ...(await original<typeof import('../../panes/src/api')>()),
  views: { of: () => view('focused', true) },
}))
vi.mock('../../workspace/src/api', () => ({ workspace: { panes: { focusedId: 'a' } } }))
const { dictatingInNote, toggleInNote } = await import('./in-note')
beforeEach(() => world.listen.mockClear())
test('a microphone the activity was not asked for with a word is not listening', async () => {
  toggleInNote(view('begun', false))
  expect(dictatingInNote()).toBe(true)
  await vi.waitFor(() => expect(dictatingInNote()).toBe(false))
  expect(world.listen).not.toHaveBeenCalled()
})
test('words said over a note that cannot be written go into the note where dictation began', async () => {
  world.word = 'word'
  const begun = view('begun', false)
  toggleInNote(begun)
  await vi.waitFor(() => expect(world.said).toBeDefined())
  world.said?.(JSON.stringify({ state: 'listening', partial: 'Hello' }))
  expect(world.written).toEqual([])
  toggleInNote(begun)
  await vi.waitFor(() => expect(world.listen).toHaveBeenLastCalledWith('word', false))
  expect(world.written).toEqual([begun])
})
