import { afterAll, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  calls: [] as { command: string; args: Record<string, unknown> | undefined }[],
  presses: [] as unknown[],
}))
vi.mock('../../platform/src/api', () => ({
  isDesktop: true,
  heldForLife: (_name: string, run: () => Promise<unknown>) => void run(),
  invoke: (command: string, args?: Record<string, unknown>) => {
    world.calls.push({ command, args })
    if (command === 'reminders_pressed') return Promise.resolve([...world.presses])
    if (command === 'reminders_press_taken') return Promise.resolve(world.presses.splice(0, 1))
    return Promise.resolve(command === 'reminders_set')
  },
}))
vi.mock('../../windows/src/api', () => ({
  hearThenTake: () => Promise.resolve(() => undefined),
}))
vi.mock('../../tasks-model/src/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../tasks-model/src/api')>()
  const { MemoryTodoDisk } = await import('../../tasks-model/test/fakes')
  const disk = new MemoryTodoDisk()
  const todos = new original.TodoStore({
    started: () => Promise.resolve(),
    openDisk: () => Promise.resolve(disk as never),
    now: () => Date.now(),
  })
  await todos.opened({ owner: null, server: null })
  return {
    ...original,
    todos,
    startTodos: () => undefined,
  }
})
const { BY_HAND, NO_LIST, todos } = await import('../../tasks-model/src/api')
const { modes } = await import('../../modes/src/api')
const { startTodoReminders } = await import('./api')
const { answeringPresses } = await import('./start.svelte')
let trayTold = () => Promise.resolve()
const answerPresses = answeringPresses(() => trayTold())
const tomorrow = new Date(Date.now() + 86_400_000)
const DAY = [tomorrow.getFullYear(), tomorrow.getMonth() + 1, tomorrow.getDate()]
  .map((one) => String(one).padStart(2, '0'))
  .join('-')
const nineMinus = (minutes: number) =>
  new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), 9, -minutes).getTime()
const lastSet = () => {
  const set = world.calls.filter((one) => one.command === 'reminders_set').at(-1)
  return set ? (set.args?.reminders as { at: number; title: string; path: string }[]) : undefined
}
afterAll(() => modes.set('remindBefore', 0))
describe('desktop todo reminders', () => {
  test('hand the system each todo reminder, and again on every change', async () => {
    modes.set('remindBefore', 0)
    startTodoReminders(trayTold)
    const made = await todos.add(NO_LIST, { title: 'Water the plants', deadline: DAY })
    if (!made.ok) throw new Error(made.error.message)
    await vi.waitFor(() =>
      expect(lastSet()?.map((one) => [one.title, one.at])).toEqual([['Water the plants', nineMinus(0)]]),
    )
    modes.set('remindBefore', 15)
    await vi.waitFor(() => expect(lastSet()?.map((one) => one.at)).toEqual([nineMinus(15)]))
    await todos.change(BY_HAND, made.value.id, { title: 'Water the ferns' })
    await vi.waitFor(() => expect(lastSet()?.map((one) => one.title)).toEqual(['Water the ferns']))
    modes.set('remindBefore', -1)
    await vi.waitFor(() => expect(lastSet()).toEqual([]))
    modes.set('remindBefore', 0)
    await vi.waitFor(() => expect(lastSet()).toHaveLength(1))
    await todos.remove(made.value.id)
    await vi.waitFor(() => expect(lastSet()).toEqual([]))
  })
  test('are handed again for the time zone the machine moved to, with nothing else changed', async () => {
    vi.stubEnv('TZ', 'Europe/Zurich')
    const made = await todos.add(NO_LIST, { title: 'Board the train', deadline: '2099-06-01', deadlineTime: '09:00' })
    if (!made.ok) throw new Error(made.error.message)
    const at = () => lastSet()?.find((one) => one.title === 'Board the train')?.at
    await vi.waitFor(() => expect(at()).toBe(Date.UTC(2099, 5, 1, 7)))
    vi.stubEnv('TZ', 'Asia/Tokyo')
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.waitFor(() => expect(at()).toBe(Date.UTC(2099, 5, 1, 0)))
    vi.unstubAllEnvs()
    await todos.remove(made.value.id)
  })
  test('take a Done pressed on the reminder as the todo done', async () => {
    const made = await todos.add(NO_LIST, { title: 'Call the bank', deadline: DAY })
    if (!made.ok) throw new Error(made.error.message)
    world.presses.push({ act: 'done', space: '', path: made.value.id, hash: '', line: 0 })
    await answerPresses()
    expect(todos.todo(made.value.id)?.done).toBe(true)
    expect(world.calls.at(-1)?.command).toBe('reminders_quietly')
  })
  test('ask whether a start for them alone is over only when the system has been told of the tray', async () => {
    const asked: number[] = []
    trayTold = () => Promise.resolve().then(() => void asked.push(world.calls.length))
    world.presses.push({ act: 'done', space: '', path: 'gone', hash: '', line: 0 })
    await answerPresses()
    expect(world.calls.slice(asked[0]).map((one) => one.command)).toEqual(['reminders_quietly'])
  })
  test('take Done pressed twice on the reminder of a repeating todo as one tick of the date it reminded of', async () => {
    const made = await todos.add(NO_LIST, { title: 'Pay rent', deadline: DAY, repeat: 'every month' })
    if (!made.ok) throw new Error(made.error.message)
    await vi.waitFor(() => expect(lastSet()?.find((one) => one.path === made.value.id)).toBeDefined())
    const reminder = lastSet()?.find((one) => one.path === made.value.id) as { hash: string } | undefined
    expect(reminder?.hash).toBe(DAY)
    const press = { act: 'done', space: '', path: made.value.id, hash: reminder?.hash ?? '', line: 0 }
    world.presses.push(press)
    await answerPresses()
    world.presses.push(press)
    await answerPresses()
    expect(todos.todos.filter((one) => one.title === 'Pay rent' && one.done).map((one) => one.deadline)).toEqual([DAY])
  })
})
