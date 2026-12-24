import { addDays } from '@orden/markdown/days'
import { runCommand } from '@orden/contracts'
import { untrack } from 'svelte'
import { modes } from '../../modes/src/api'
import { askToShow, notify } from '../../notify/src/api'
import { dayOf, heldForLife, instantAt, invoke, isDesktop, log } from '../../platform/src/api'
import {
  keepMoments,
  NO_LIST,
  REMIND_AT,
  type Reminder,
  setMoments,
  startTodos,
  todos,
} from '../../tasks-model/src/api'
import { eachMinute } from '../../ui-controls/src/api'
import { hearThenTake } from '../../windows/src/api'
import { type Host, Scheduler } from './scheduler'

const WORDS = { done: 'Done', snooze: 'Snooze', minutes: '15 min', hour: '60 min', tomorrow: 'Tomorrow' }
const later = (run: () => void, ms: number) => {
  const timer = setTimeout(run, ms)
  return () => clearTimeout(timer)
}
function untilTomorrow(at: number): number {
  const next = instantAt(addDays(dayOf(at), 1), REMIND_AT)
  return Math.max(1, Math.round((next - at) / 60_000))
}
const showTodos = () => void runCommand('views.todos')
const host: Host = {
  todos: () => (todos.openedFor === undefined ? null : todos.todos),
  before: () => modes.remindBefore,
  now: () => Date.now(),
  set: setMoments,
  keep: keepMoments,
  async hand(plan: readonly Reminder[]) {
    if (!isDesktop) {
      if (plan.some((one) => one.at > Date.now())) askToShow()
      return false
    }
    const reminders = plan.map((one) => ({ ...one, tomorrow: untilTomorrow(one.at) }))
    return invoke<boolean>('reminders_set', { reminders, words: WORDS })
  },
  show: (one) => notify(one.title, one.body, `todo-reminder-${one.id}`, showTodos),
  later,
}
export async function answerPresses(): Promise<void> {
  const said = await invoke<unknown>('reminders_taken').catch(() => [])
  const presses = Array.isArray(said) ? (said as { act?: unknown; path?: unknown; hash?: unknown }[]) : []
  for (const { act, path, hash } of presses) {
    if (typeof path !== 'string' || !path) continue
    if (act === 'done')
      await todos.change(NO_LIST, path, { done: true }, typeof hash === 'string' && hash ? hash : undefined)
    else if (act === 'open') showTodos()
  }
  if (presses.length) await invoke('reminders_quietly').catch(() => undefined)
}
function lead(): Promise<never> {
  const scheduler = new Scheduler(host)
  $effect.root(() => {
    $effect(() => {
      eachMinute()
      const seen = [modes.remindBefore, todos.openedFor, todos.todos]
      if (seen.length) untrack(() => scheduler.changed())
    })
  })
  return new Promise<never>(() => undefined)
}
let started = false
export function startTodoReminders(): void {
  if (started) return
  started = true
  startTodos()
  heldForLife('orden:todo-reminders', lead)
  if (!isDesktop) return
  hearThenTake('orden://reminder', () => void answerPresses()).catch((error: unknown) =>
    log('warn', `reminders are not heard: ${String(error)}`),
  )
}
