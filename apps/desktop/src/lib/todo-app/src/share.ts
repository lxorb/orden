import { arrivedFrom, shareShown } from '../../share-sheet/src/api'
import type { Todo } from '../../tasks-model/src/api'
import { sharedWords } from './phone'
import TodoShare from './TodoShare.svelte'

const GONE = 400
export async function askTodo(json: string, opened: (id: string) => void): Promise<void> {
  const arrived = arrivedFrom(json)
  const words = arrived && sharedWords(arrived)
  if (!words) return
  const { showOver, sayShared } = await shareShown()
  const made = await new Promise<Todo | null>((settle) => {
    const close = showOver(TodoShare, {
      arrived,
      words,
      onsaved: (one: Todo | null) => {
        settle(one)
        setTimeout(close, GONE)
      },
    })
  })
  if (made) sayShared('Todo added', () => opened(made.id))
}
