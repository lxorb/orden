import 'fake-indexeddb/auto'
import { providePort } from '@orden/contracts'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { addTask, tickTask, todos } from '../../tasks-model/src/api'
import { followHanded, planOf, pressesOf, widgetOf } from './api'

providePort('sync.account', {
  token: null,
  user: null,
  spaces: [],
  signedIn: false,
  loadSpaces: async () => undefined,
  recheck: async () => undefined,
  signedOutBy: () => false,
  forgetWithSession: () => undefined,
  askBeforeLeaving: () => undefined,
})
const TODAY = '2026-12-12'
beforeEach(() => vi.setSystemTime(new Date(`${TODAY}T12:00:00.000Z`)))
afterEach(() => vi.useRealTimers())
test('Done pressed twice on the reminder of a repeating todo ticks the date it reminded of once', async () => {
  const made = await addTask('Pay rent', { typed: false })
  if (!made) throw new Error('no todo')
  await todos.update(made.id, { deadline: '2099-11-15', repeat: 'every month' })
  const plan = JSON.parse(planOf(todos.todos, Date.parse(TODAY), 0)) as { reminders: { path: string; hash: string }[] }
  const reminder = plan.reminders.find((one) => one.path === made.id)
  expect(reminder?.hash).toBe('2099-11-15')
  const handedBack = JSON.stringify([{ act: 'done', path: made.id, hash: reminder?.hash }])
  for (const press of [...pressesOf(handedBack), ...pressesOf(handedBack)]) {
    await tickTask(press.id, true, press.hash || undefined)
  }
  expect(todos.todos.filter((one) => one.title === 'Pay rent' && one.done).map((one) => one.deadline)).toEqual([
    '2099-11-15',
  ])
  expect(todos.todo(made.id)?.deadline).toBe('2099-12-15')
})
test('Done pressed twice on the widget row of a repeating todo ticks the date the row showed once', async () => {
  const made = await addTask('Water plants', { typed: false })
  if (!made) throw new Error('no todo')
  await todos.update(made.id, { deadline: TODAY, repeat: 'every week' })
  const widget = JSON.parse(widgetOf(todos.todos, TODAY)) as { today: { tasks: { at: string; occurrence?: string }[] } }
  const row = widget.today.tasks.find((one) => one.at === made.id)
  expect(row?.occurrence).toBe(TODAY)
  const handed = JSON.stringify({ tick: row?.at, tickSpace: '', tickOccurrence: row?.occurrence })
  const page = window as unknown as Record<'__ordenFrame', (word: string) => void> & Record<'__ordenHanded', () => void>
  vi.stubGlobal('__ORDEN_SYSTEM__', { askForTheFrame: () => page.__ordenFrame('word'), handed: () => handed })
  const ticks: Promise<boolean>[] = []
  const none = () => undefined
  const tick = (id: string, seen?: string | null) => void ticks.push(tickTask(id, true, seen))
  const stop = followHanded({ add: none, open: none, go: none, tick })
  await vi.waitFor(() => expect(ticks).toHaveLength(1))
  expect(await ticks[0]).toBe(true)
  page.__ordenHanded()
  await vi.waitFor(() => expect(ticks).toHaveLength(2))
  expect(await ticks[1]).toBe(false)
  stop()
  vi.unstubAllGlobals()
  expect(todos.todos.filter((one) => one.title === 'Water plants' && one.done).map((one) => one.deadline)).toEqual([
    TODAY,
  ])
})
