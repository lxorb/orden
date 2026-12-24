import { asked, type Args } from '../../crate/src/api'
import {
  invoke,
  isDesktop,
  isRecord,
  isString,
  log,
  method,
  oneAtATime,
  parsed,
  wordSaid,
} from '../../platform/src/api'
import { BY_HAND, type TodoStore } from './store.svelte'
import { occurrenceSeen } from './todo'

type Press = Record<string, unknown>
interface Presses {
  held(): Promise<unknown>
  taken(press: Press): Promise<unknown>
}
function pressesHere(): Presses {
  if (isDesktop) {
    return {
      held: () => invoke('reminders_pressed'),
      taken: (press) => invoke('reminders_press_taken', { press } as Args<'reminders_press_taken'>),
    }
  }
  const [read, taken] = [method('presses'), method('pressTaken')]
  if (read && taken) {
    return {
      held: async () => parsed(read(await wordSaid())),
      taken: async (press) => taken(await wordSaid(), JSON.stringify(press)),
    }
  }
  return {
    held: async () => parsed(await asked<string>('plugin:orden-phone-reminders|presses')),
    taken: (press) => asked('plugin:orden-phone-reminders|answered', press),
  }
}
async function answered(todos: TodoStore, { act, path, hash }: Press, open: (id: string) => void): Promise<boolean> {
  if (!isString(path) || !path) return true
  if (act === 'open') open(path)
  if (act !== 'done') return true
  const seen = occurrenceSeen(isString(hash) ? hash : undefined)
  const made = await todos.change(BY_HAND, path, { done: true }, seen)
  if (!made.ok) log('warn', `the todo ${path} was not ticked: ${made.error.message}`)
  return made.ok || made.error.kind !== 'failed'
}
export function answersPresses(
  todos: TodoStore,
  open: (id: string) => void = () => undefined,
  then: () => unknown = () => undefined,
): () => Promise<void> {
  return oneAtATime(async () => {
    const presses = pressesHere()
    const held = await presses.held()
    const all = Array.isArray(held) ? held.filter(isRecord) : []
    for (const press of all) if (await answered(todos, press, open)) await presses.taken(press)
    if (all.length) await then()
  })
}
