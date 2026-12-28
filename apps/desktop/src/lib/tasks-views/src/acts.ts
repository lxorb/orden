import type { TypedTodo } from '@orden/bases/language'
import { onceLoaded, type Result, sayNotice, pressLoaded } from '@orden/contracts'
import {
  fittedDescription,
  occurrenceOf,
  placedBetween,
  titledOf,
  todos,
  type Todo,
  type TodoChange,
  type TodoPatch,
} from '../../tasks-model/src/api'
import { prompt } from '../../ui-kit/src/api'
import { undoToast } from '../../undo-toast/src/api'
import type { Shown } from './shown.svelte'

const withAi = onceLoaded(async () => {
  if (!__AI__ || __ORDEN_APP__ !== 'orden') throw new Error('Only Orden has AI')
  return (await import('../../ai-chat/src/api')).todoWithAi()
})
export type Adds = (read: TypedTodo) => Promise<Result<Todo>>
export interface Typing {
  add(adds: Adds): Promise<boolean>
  empty(): boolean
}
export function addTodo(shown: Shown, read: TypedTodo, into: TodoPatch = {}): Promise<Result<Todo>> {
  const { label } = shown.filter
  const labels = [...(label === null ? [] : [label]), ...(into.labels ?? []), ...read.labels]
  return todos.add(shown, { ...into, ...read, ...titledOf(read.title), labels })
}
const refusal = (made: Result<unknown> | undefined): string | null =>
  !made || made.ok ? null : made.error.kind === 'missing' ? 'the todo was not kept' : made.error.message
export async function patchTodo(shown: Shown, id: string, patch: TodoChange): Promise<string | null> {
  return refusal(await todos.change(shown, id, patch))
}
async function together<One>(
  all: readonly One[],
  change: (one: One) => Promise<Result<unknown>>,
  acted: (ones: readonly One[]) => void = () => undefined,
): Promise<boolean> {
  const made = await Promise.all(all.map(change))
  const done = all.filter((_, at) => made[at]?.ok)
  if (done.length) acted(done)
  const lost = made.find((one) => !one.ok && (one.error.kind === 'failed' || one.error.kind === 'invalid'))
  const words = refusal(lost ?? (done.length ? undefined : made[0]))
  if (words !== null) sayNotice(words)
  return done.length > 0
}
export async function tickTodos(shown: Shown, seen: readonly Todo[], done: boolean): Promise<void> {
  await together(
    seen,
    (one) => todos.change(shown, one.id, { done }, occurrenceOf(one)),
    (acted) => {
      if (done) undoToast.offer('done', () => together(acted, (one) => todos.change(shown, one.id, { done: false })))
    },
  )
}
export async function patchTodos(shown: Shown, ids: readonly string[], patch: TodoChange): Promise<void> {
  await together(ids, (id) => todos.change(shown, id, patch))
}
export async function removeTodos(ids: readonly string[]): Promise<boolean> {
  if (!ids.length) return false
  if (ids.length > 1) {
    const sure = await prompt.confirm('app', {
      title: `Delete ${String(ids.length)} todos?`,
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!sure) return false
  }
  return together(
    ids.filter((id) => todos.todo(id)),
    (id) => todos.remove(id),
    (gone) => undoToast.offer('deleted', () => together(gone, (id) => todos.restore(id))),
  )
}
function ascending(list: readonly Todo[]): boolean {
  return list.every((one, at) => at === 0 || (list[at - 1]?.order ?? -Infinity) < one.order)
}
export async function placeTodos(shown: Shown, list: readonly Todo[], [id, ...more]: readonly string[]): Promise<void> {
  const at = list.findIndex((one) => one.id === id)
  if (id !== undefined && !more.length && ascending(list.filter((one) => one.id !== id))) {
    await patchTodos(shown, [id], { order: placedBetween(list[at - 1], list[at + 1]) })
    return
  }
  const moved = list.flatMap(({ id, order }, index) => (order === index + 1 ? [] : [{ id, order: index + 1 }]))
  await together(moved, ({ id, order }) => todos.change(shown, id, { order }))
}
const LINK = /\[\[([^\]\n]+)\]\]/g
export const linksIn = (description: string): string[] => [
  ...new Set([...description.matchAll(LINK)].flatMap((one) => (one[1] ? [one[1].trim()] : []))),
]
export async function linkNotes(shown: Shown, todo: Todo, names: readonly string[]): Promise<void> {
  await patchTodos(shown, [todo.id], ({ description }) => {
    const fresh = names.filter((one) => !linksIn(description).includes(one))
    if (!fresh.length) return {}
    const lines = fresh.map((one) => `[[${one}]]`).join('\n')
    return { description: fittedDescription(description.trim() ? `${description.trimEnd()}\n${lines}` : lines) }
  })
}
export const distinct = (listed: readonly Todo[]): Todo[] => [...new Map(listed.map((one) => [one.id, one])).values()]
export async function doWithAi(todo: Todo, space: string | null): Promise<boolean> {
  if (!__AI__ || __ORDEN_APP__ !== 'orden') return false
  return (await pressLoaded(withAi)).doWithAi(todo, space ?? '')
}
