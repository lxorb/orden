import { runCommand } from '@orden/contracts'
import { addEntry, type Todo } from '../../tasks-model/src/api'
import type { Entry } from './entry'

export async function addTask(entry: Entry, options: { open?: boolean; id?: string } = {}): Promise<Todo | null> {
  const added = await addEntry(entry, options.id)
  if (added && options.open) await runCommand('views.todos')
  return added
}
