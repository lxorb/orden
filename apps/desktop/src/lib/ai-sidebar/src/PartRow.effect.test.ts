import { expect, test, vi } from 'vitest'
import { draw } from '../test/stage.svelte'

vi.mock('../../ai-chat/src/store/chat.svelte', async () => ({ chat: (await import('../test/stage.svelte')).panel }))
const PartRow = (await import('./PartRow.svelte')).default
test('a tool from another server is named by its own name beside its server, never as Orden’s (#2227)', () => {
  const row = (verb: string) => {
    const part = { kind: 'tool', id: 't1', verb, args: { path: 'Birds/Herons.md' }, state: 'done' }
    const { texts } = draw(PartRow, { part })
    return [...texts('.verb'), ...texts('.object'), ...texts('.server')]
  }
  expect(row('mcp__notes__read_note')).toEqual(['read_note', 'Herons', 'notes'])
  expect(row('mcp__orden__read_note')).toEqual(['Read', 'Herons'])
})
