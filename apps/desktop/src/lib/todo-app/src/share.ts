import { arrivedFrom, shareShown } from '../../share-sheet/src/api'
import type { Todo } from '../../tasks-model/src/api'
import { sharedWords } from './phone'
import TodoShare from './TodoShare.svelte'

export async function askTodo(json: string, opened: (id: string) => void): Promise<void> {
  const arrived = arrivedFrom(json)
  const words = arrived && sharedWords(arrived)
  if (!words) return
  const { askOver, sayShared, showOver } = await shareShown()
  const made = await askOver<Todo>((asking) => showOver(TodoShare, { arrived, words, ...asking }))
  if (made) sayShared('Todo added', () => opened(made.id))
}
