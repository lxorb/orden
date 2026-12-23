import { arrivedFrom, shareShown } from '../../share-sheet/src/api'
import { sharedWords } from './phone'
import TodoShare from './TodoShare.svelte'

export async function askTodo(json: string, opened: (id: string) => void): Promise<void> {
  const arrived = arrivedFrom(json)
  const words = arrived && sharedWords(arrived)
  if (!words) return
  const { askOver, sayShared } = await shareShown()
  const made = await askOver(TodoShare, { arrived, words })
  if (made) sayShared('Todo added', () => opened(made.id))
}
