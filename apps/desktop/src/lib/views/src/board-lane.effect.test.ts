import { answer, readBase } from '@orden/bases'
import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'
import { columnsOf } from './columns'
import { contextFor } from './context'
import { noteRow } from './fixture'
import { kitFor } from './kit'

const seen = vi.hoisted(() => ({ takes: new Map<unknown, (...args: unknown[]) => void>(), wrote: [] as unknown[] }))
vi.mock('./drag.svelte', async (original) => ({
  ...(await original<object>()),
  droppable: (node: HTMLElement, take: (...args: unknown[]) => void) => void seen.takes.set(node, take),
}))
vi.mock('./act', async (original) => ({
  ...(await original<object>()),
  writeRow: (_row: unknown, change: unknown) => Promise.resolve(seen.wrote.push(change) > 0),
}))
const BoardLayout = (await import('./BoardLayout.svelte')).default

test('a card dropped in the lane of no value loses the value of its own lane', () => {
  const base = readBase(
    'views: [{ type: kanban, groupBy: { property: note.status, direction: ASC }, orden: { subGroupBy: { property: note.team, direction: ASC } } }]',
  )
  const rows = [noteRow('A.md', 'status: Doing\nteam: Red'), noteRow('B.md', 'status: Doing')]
  const context = contextFor({ rows, today: '2026-10-04', now: '2026-10-04T10:00:00' })
  const columns = columnsOf(base, 0, rows)
  const live = { base, at: 0, view: base.views[0], rows, context, columns, colourOf: () => null }
  const target = document.createElement('div')
  document.body.append(target)
  const kit = kitFor(
    { ...live, today: context.today, answer: answer(base, 0, rows, context) } as never,
    {},
    null,
    false,
  )
  const board = mount(BoardLayout, { target, props: { kit } })
  flushSync()
  const lane = target.querySelector('[data-column="Doing"][data-lane=""]')
  seen.takes.get(lane)?.(rows[0], { x: 0, y: 0 }, lane, { property: 'note.status', key: 'Doing', lane: 'Red' })
  expect(seen.wrote).toEqual([{ note: { team: null } }])
  void unmount(board)
  target.remove()
})
