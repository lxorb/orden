import { answer, readBase, type Row } from '@orden/bases'
import { flushSync, mount, unmount } from 'svelte'
import { expect, onTestFinished, test, vi } from 'vitest'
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

function shown(view: string, rows: Row[]) {
  const base = readBase(`views: [{ type: kanban, groupBy: { property: note.status, direction: ASC }, ${view} }]`)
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
  onTestFinished(() => {
    void unmount(board)
    target.remove()
  })
  return target
}
function drop(target: HTMLElement, row: Row | undefined, place: string, from: object) {
  const into = target.querySelector(place)
  seen.takes.get(into)?.(row, { x: 0, y: 0 }, into, { property: 'note.status', ...from })
  flushSync()
}
test('a card dropped in the lane of no value loses the value of its own lane', () => {
  const rows = [noteRow('A.md', 'status: Doing\nteam: Red'), noteRow('B.md', 'status: Doing')]
  const target = shown('orden: { subGroupBy: { property: note.team, direction: ASC } }', rows)
  drop(target, rows[0], '[data-column="Doing"][data-lane=""]', { key: 'Doing', lane: 'Red' })
  expect(seen.wrote).toEqual([{ note: { team: null } }])
})
test('a card moved on before its first move is written is shown only where it went last', () => {
  const rows = [noteRow('A.md', 'status: Doing'), noteRow('B.md', 'status: Done'), noteRow('C.md', 'status: Todo')]
  const target = shown('orden: {}', rows)
  drop(target, rows[0], '[data-column="Done"]', { key: 'Doing' })
  drop(target, rows[0], '[data-column="Todo"]', { key: 'Done' })
  const cards = ['Doing', 'Done', 'Todo'].map(
    (one) => target.querySelectorAll(`[data-column="${one}"] [data-index]`).length,
  )
  expect(cards).toEqual([0, 1, 2])
})
