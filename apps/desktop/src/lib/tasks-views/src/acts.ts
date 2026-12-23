import type { TypedTodo } from '@orden/bases/language'
import { type Result, todoAi } from '@orden/contracts'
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
export async function patchTodo(id: string, patch: TodoChange, seen?: string | null): Promise<string | null> {
  const kept = await todos.update(id, patch, seen)
  return kept.ok ? null : kept.error.message
}
export async function tickTodos(shown: Shown, seen: readonly Todo[], done: boolean): Promise<void> {
  if (done && !shown.showDone) for (const one of seen) shown.linger(one.id)
  const failed = await Promise.all(seen.map((one) => patchTodo(one.id, { done }, occurrenceOf(one))))
  const acted = seen.filter((_, at) => failed[at] === null)
  if (!done || !acted.length) return
  undoToast.offer('done', () => Promise.all(acted.map((one) => patchTodo(one.id, { done: false }))))
}
export async function patchTodos(ids: readonly string[], patch: TodoChange): Promise<void> {
  await Promise.all(ids.map((id) => patchTodo(id, patch)))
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
  const gone = await Promise.all(ids.map((id) => todos.remove(id)))
  if (!gone.some((one) => one.ok)) return false
  undoToast.offer('deleted', () => Promise.all(ids.map((id) => todos.restore(id))))
  return true
}
function ascending(list: readonly Todo[]): boolean {
  return list.every((one, at) => at === 0 || (list[at - 1]?.order ?? -Infinity) < one.order)
}
export async function placeTodos(list: readonly Todo[], ids: readonly string[]): Promise<void> {
  const [one] = ids
  if (ids.length === 1 && one !== undefined) {
    await placeTodo(list, one)
    return
  }
  await Promise.all(
    list.flatMap((todo, index) => (todo.order === index + 1 ? [] : [patchTodo(todo.id, { order: index + 1 })])),
  )
}
export async function placeTodo(list: readonly Todo[], id: string): Promise<void> {
  const at = list.findIndex((one) => one.id === id)
  if (at === -1) return
  const others = list.filter((one) => one.id !== id)
  if (ascending(others)) {
    await patchTodo(id, { order: placedBetween(list[at - 1], list[at + 1]) })
    return
  }
  await Promise.all(
    list.flatMap((one, index) => (one.order === index + 1 ? [] : [patchTodo(one.id, { order: index + 1 })])),
  )
}
const LINK = /\[\[([^\]\n]+)\]\]/g
export const linksIn = (description: string): string[] => [
  ...new Set([...description.matchAll(LINK)].flatMap((one) => (one[1] ? [one[1].trim()] : []))),
]
export async function linkNotes(todo: Todo, names: readonly string[]): Promise<void> {
  await patchTodo(todo.id, ({ description }) => {
    const fresh = names.filter((one) => !linksIn(description).includes(one))
    if (!fresh.length) return {}
    const lines = fresh.map((one) => `[[${one}]]`).join('\n')
    return { description: fittedDescription(description.trim() ? `${description.trimEnd()}\n${lines}` : lines) }
  })
}
export async function doWithAi(todo: Todo, space: string | null): Promise<boolean> {
  return (await todoAi()?.run(todo, space ?? '')) ?? false
}
