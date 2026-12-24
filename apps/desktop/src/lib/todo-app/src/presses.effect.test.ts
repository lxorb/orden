import 'fake-indexeddb/auto'
import { providePort } from '@orden/contracts'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { addTask, laidOut, BY_HAND, todos } from '../../tasks-model/src/api'
import { followHanded, planOf, pressesOf, watchPhone, widgetOf } from './api'

const TODAY = '2026-12-12'
const said: string[] = []
providePort('shell.notice', { say: (words) => void said.push(words) })
beforeEach(() => {
  said.length = 0
  vi.setSystemTime(new Date(`${TODAY}T12:00:00.000Z`))
})
afterEach(() => vi.useRealTimers())
test('Done pressed twice on the reminder of a repeating todo ticks the date it reminded of once', async () => {
  const made = await addTask('Pay rent', { typed: false })
  if (!made) throw new Error('no todo')
  await todos.change(BY_HAND, made.id, { deadline: '2099-11-15', repeat: 'every month' })
  const plan = JSON.parse(planOf(laidOut(todos.todos, Date.parse(TODAY), 0, {}))) as {
    reminders: { path: string; hash: string }[]
  }
  const reminder = plan.reminders.find((one) => one.path === made.id)
  expect(reminder?.hash).toBe('2099-11-15')
  const handedBack = JSON.stringify([{ act: 'done', path: made.id, hash: reminder?.hash }])
  for (const press of [...pressesOf(handedBack), ...pressesOf(handedBack)]) {
    await todos.change(BY_HAND, press.id, { done: true }, press.hash || undefined)
  }
  expect(todos.todos.filter((one) => one.title === 'Pay rent' && one.done).map((one) => one.deadline)).toEqual([
    '2099-11-15',
  ])
  expect(todos.todo(made.id)?.deadline).toBe('2099-12-15')
})
test('a reminder a move east puts into the past is handed to the phone until it takes it, and only once', async () => {
  vi.stubEnv('TZ', 'Europe/Zurich')
  vi.setSystemTime(new Date(`${TODAY}T05:00:00.000Z`))
  const made = await addTask('Board the train', { typed: false })
  if (!made) throw new Error('no todo')
  await todos.change(BY_HAND, made.id, { deadline: TODAY })
  const plans: { reminders: { at: number }[]; late: { title: string }[] }[] = []
  const page = window as unknown as Record<'__ordenFrame', (word: string) => void>
  vi.stubGlobal('__ORDEN_SYSTEM__', {
    askForTheFrame: () => page.__ordenFrame('word'),
    reminders: (_word: string, json: string) => {
      plans.push(JSON.parse(json) as (typeof plans)[number])
      if (plans.length === 2) throw new Error('a reminder could not be scheduled')
    },
    remindersTaken: () => '[]',
  })
  const mine = () => todos.todos.filter((one) => one.id === made.id)
  const stop = watchPhone(mine, () => TODAY, { before: 0 } as Parameters<typeof watchPhone>[2])
  await vi.waitFor(() => expect(plans.at(-1)?.reminders).toHaveLength(1), 3000)
  vi.stubEnv('TZ', 'Asia/Tokyo')
  document.dispatchEvent(new Event('visibilitychange'))
  await vi.waitFor(() => expect(plans).toHaveLength(2), 3000)
  document.dispatchEvent(new Event('visibilitychange'))
  await vi.waitFor(() => expect(plans).toHaveLength(3), 3000)
  document.dispatchEvent(new Event('visibilitychange'))
  await vi.waitFor(() => expect(plans).toHaveLength(4), 3000)
  const late = ['Board the train']
  expect(plans.map((plan) => plan.late.map((one) => one.title))).toEqual([[], late, late, []])
  stop()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})
test('reminders the phone refuses are told once and handed over again until it takes them', async () => {
  let refuses = true
  let handed = 0
  const page = window as unknown as Record<'__ordenFrame', (word: string) => void>
  vi.stubGlobal('__ORDEN_SYSTEM__', {
    askForTheFrame: () => page.__ordenFrame('word'),
    reminders: () => {
      handed += 1
      if (refuses) throw new Error('a reminder could not be scheduled')
    },
    remindersTaken: () => '[]',
  })
  const watched = () =>
    watchPhone(
      () => todos.todos,
      () => TODAY,
      { before: 0 } as Parameters<typeof watchPhone>[2],
    )
  let stop = watched()
  const looksAgain = async (times: number) => {
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(handed).toBe(times), 3000)
  }
  await vi.waitFor(() => expect(handed).toBe(1), 3000)
  await looksAgain(2)
  expect(said).toEqual(['Reminders could not be set and will not ring'])
  refuses = false
  await looksAgain(3)
  const next = await addTask('Call the harbour', { typed: false })
  await todos.change(BY_HAND, next?.id ?? '', { deadline: '2099-01-01' })
  await vi.waitFor(() => expect(handed).toBe(4), 3000)
  expect(said).toHaveLength(1)
  const restarted = async (refusing: boolean, times: number) => {
    stop()
    refuses = refusing
    const before = handed
    stop = watched()
    await vi.waitFor(() => expect(handed).toBe(before + 1), 3000)
    await vi.waitFor(() => expect(said).toHaveLength(times))
  }
  await restarted(true, 2)
  await restarted(true, 2)
  const added = await addTask('Pay the harbour', { typed: false })
  await todos.change(BY_HAND, added?.id ?? '', { deadline: '2099-01-02' })
  await restarted(true, 3)
  await restarted(false, 3)
  await restarted(true, 4)
  stop()
  const last = await addTask('Leave the harbour', { typed: false })
  await todos.change(BY_HAND, last?.id ?? '', { deadline: '2099-01-03' })
  const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
  said.length = 0
  handed = 0
  stop = watched()
  await vi.waitFor(() => expect(handed).toBe(1), 3000)
  await looksAgain(2)
  await looksAgain(3)
  expect(full).toHaveBeenCalled()
  expect(said.filter((words) => words.startsWith('Reminders'))).toHaveLength(1)
  stop()
  full.mockRestore()
  vi.unstubAllGlobals()
})
test('Done pressed twice on the widget row of a repeating todo ticks the date the row showed once', async () => {
  const made = await addTask('Water plants', { typed: false })
  if (!made) throw new Error('no todo')
  await todos.change(BY_HAND, made.id, { deadline: TODAY, repeat: 'every week' })
  const widget = JSON.parse(widgetOf(todos.todos, TODAY)) as { today: { tasks: { at: string; occurrence?: string }[] } }
  const row = widget.today.tasks.find((one) => one.at === made.id)
  expect(row?.occurrence).toBe(TODAY)
  const handed = JSON.stringify({ tick: row?.at, tickSpace: '', tickOccurrence: row?.occurrence })
  const page = window as unknown as Record<'__ordenFrame', (word: string) => void> & Record<'__ordenHanded', () => void>
  vi.stubGlobal('__ORDEN_SYSTEM__', { askForTheFrame: () => page.__ordenFrame('word'), handed: () => handed })
  const ticks: Promise<boolean>[] = []
  const none = () => undefined
  const tick = (id: string, seen?: string | null) =>
    void ticks.push(todos.change(BY_HAND, id, { done: true }, seen).then((one) => one.ok))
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
