import type { TypedTodo } from '@orden/bases/language'
import { type Result, sayNotice, todoAi } from '@orden/contracts'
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

export type Adds = (read: TypedTodo) => Promise<Result<Todo>>
export interface Typing {
  add(adds: Adds): Promise<boolean>
  empty(): boolean
}
export function typedPatch(read: TypedTodo): TodoPatch {
  return {
    labels: read.labels,
    ...(read.start === undefined ? {} : { start: read.start }),
    ...(read.startTime === undefined ? {} : { startTime: read.startTime }),
    ...(read.deadline === undefined ? {} : { deadline: read.deadline }),
    ...(read.deadlineTime === undefined ? {} : { deadlineTime: read.deadlineTime }),
    ...(read.priority === undefined ? {} : { priority: read.priority }),
    ...(read.repeat === undefined ? {} : { repeat: read.repeat }),
  }
}
export function addTodo(shown: Shown, read: TypedTodo, patch: TodoPatch = typedPatch(read)): Promise<Result<Todo>> {
  const labels = [...new Set([...(shown.filter.label === null ? [] : [shown.filter.label]), ...(patch.labels ?? [])])]
  return todos.add({ ...titledOf(read.title), ...patch, labels })
}
const refusal = (made: Result<unknown> | undefined): string | null =>
  !made || made.ok ? null : made.error.kind === 'missing' ? 'the todo was not kept' : made.error.message
export async function patchTodo(id: string, patch: TodoChange, seen?: string | null): Promise<string | null> {
  return refusal(await todos.update(id, patch, seen))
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
  if (done && !shown.showDone) for (const one of seen) shown.linger(one.id)
  await together(
    seen,
    (one) => todos.update(one.id, { done }, occurrenceOf(one)),
    (acted) => {
      if (done) undoToast.offer('done', () => together(acted, (one) => todos.update(one.id, { done: false })))
    },
  )
}
export async function patchTodos(ids: readonly string[], patch: TodoChange): Promise<void> {
  await together(ids, (id) => todos.update(id, patch))
}
export async function removeTodo(id: string): Promise<void> {
  await removeTodos([id])
}
export async function removeTodos(ids: readonly string[]): Promise<boolean> {
  if (!ids.length) return false
  if (ids.length > 1) {
    const sure = await prompt.confirm({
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
export async function placeTodos(list: readonly Todo[], [id, ...more]: readonly string[]): Promise<void> {
  const at = list.findIndex((one) => one.id === id)
  if (id !== undefined && !more.length && ascending(list.filter((one) => one.id !== id))) {
    await patchTodos([id], { order: placedBetween(list[at - 1], list[at + 1]) })
    return
  }
  const moved = list.flatMap(({ id, order }, index) => (order === index + 1 ? [] : [{ id, order: index + 1 }]))
  await together(moved, ({ id, order }) => todos.update(id, { order }))
}
const LINK = /\[\[([^\]\n]+)\]\]/g
export const linksIn = (description: string): string[] => [
  ...new Set([...description.matchAll(LINK)].flatMap((one) => (one[1] ? [one[1].trim()] : []))),
]
export async function linkNotes(todo: Todo, names: readonly string[]): Promise<void> {
  await patchTodos([todo.id], ({ description }) => {
    const fresh = names.filter((one) => !linksIn(description).includes(one))
    if (!fresh.length) return {}
    const lines = fresh.map((one) => `[[${one}]]`).join('\n')
    return { description: fittedDescription(description.trim() ? `${description.trimEnd()}\n${lines}` : lines) }
  })
}
export async function doWithAi(todo: Todo, space: string | null): Promise<boolean> {
  return (await todoAi()?.run(todo, space ?? '')) ?? false
}
