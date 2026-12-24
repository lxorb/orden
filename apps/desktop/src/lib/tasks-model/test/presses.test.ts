import { beforeEach, describe, expect, test, vi } from 'vitest'
import { MemoryTodoDisk, storeOn } from './fakes'

interface Press {
  act: string
  path: string
  hash?: string
}
const world = vi.hoisted(() => ({ on: '', held: [] as unknown[], drops: true }))
const name = ({ act, path, hash }: Press) => [act, path, hash ?? ''].join()
const taken = (press: Press) => {
  if (!world.drops) throw new Error('the app ended')
  world.held = world.held.filter((one) => name(one as Press) !== name(press))
  return null
}
vi.mock('../../platform/src/api', () => ({
  get isDesktop() {
    return world.on === 'desktop'
  },
  wordSaid: () => Promise.resolve('word'),
  method: (asked: string) =>
    world.on !== 'android'
      ? undefined
      : asked === 'presses'
        ? (word: string) => (word === 'word' ? JSON.stringify(world.held) : '[]')
        : (_word: string, press: string) => taken(JSON.parse(press) as Press),
  invoke: async (command: string, args: { press: Press }) => {
    if (command === 'reminders_pressed') return structuredClone(world.held)
    if (command === 'reminders_press_taken') return taken(args.press)
    throw new Error(`no such command: ${command}`)
  },
}))
vi.mock('../../crate/src/api', () => ({
  asked: async (command: string, args: Press) => {
    if (command === 'plugin:orden-phone-reminders|presses') return JSON.stringify(world.held)
    if (command === 'plugin:orden-phone-reminders|answered') return taken(args)
    throw new Error(`no such command: ${command}`)
  },
}))
const disk = new MemoryTodoDisk()
const todos = storeOn(disk)
const { answersPresses, NO_LIST } = await import('../src/api')
beforeEach(() => Object.assign(world, { held: [], drops: true }))
describe.each(['android', 'ios', 'desktop'])('a press kept by the system, on %s', (on) => {
  test('stays there until its todo is written, and one that is read twice ticks one date', async () => {
    world.on = on
    await todos.opened({ owner: null, server: null })
    const made = await todos.add(NO_LIST, { title: on, deadline: '2026-11-15', repeat: 'every week' })
    if (!made.ok) throw new Error(made.error.message)
    const press = { act: 'done', path: made.value.id, hash: '2026-11-15' }
    const opened: string[] = []
    const look = answersPresses(todos, (id) => opened.push(id))
    const ticked = () => todos.todos.filter((one) => one.title === on && one.done).map((one) => one.deadline)
    world.held = [press, { act: 'open', path: 'other', hash: '' }, { act: 'done' }, 7]
    const put = vi.spyOn(disk, 'put').mockRejectedValue(new Error('disk full'))
    await look()
    put.mockRestore()
    expect([ticked(), opened, world.held]).toEqual([[], ['other'], [press, 7]])
    world.drops = false
    await expect(look()).rejects.toThrow('the app ended')
    expect([ticked(), world.held]).toEqual([['2026-11-15'], [press, 7]])
    world.drops = true
    await look()
    expect([ticked(), world.held]).toEqual([['2026-11-15'], [7]])
  })
})
