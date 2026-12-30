import { expect, test } from 'vitest'
import { BY_HAND, type Todo, type TodoPatch } from '../src/api'
import { added, MemoryTodoDisk, storeOn } from './fakes'

const subtask = { id: 's', title: 'Step', done: false }
const TAKES: { readonly [K in keyof TodoPatch]-?: readonly Todo[K][] } = {
  title: ['Words'],
  description: ['Words', ''],
  labels: [['home'], []],
  start: ['2026-11-20', null],
  deadline: ['2026-11-20', null],
  startTime: ['09:30', null],
  deadlineTime: ['09:30', null],
  priority: [0, 3],
  done: [true, false],
  subtasks: [[subtask], []],
  repeat: ['every week', null],
  order: [0, 1.5],
}
const WRONG = [null, true, {}, [null], NaN]
test.each(Object.entries(TAKES))(
  '%s takes what its type allows, and refuses null where it does not',
  async (key, takes) => {
    const store = storeOn(new MemoryTodoDisk())
    await store.opened({ owner: null, server: null })
    const { id } = await added(store, { title: 'Trip', start: '2026-11-18', deadline: '2026-11-19' })
    const said = (value: unknown) => store.change(BY_HAND, id, { [key]: value })
    for (const value of takes) expect(await said(value)).toMatchObject({ ok: true, value: { [key]: value } })
    const was = store.todo(id)
    for (const value of WRONG.filter((one) => !takes.some((fine) => fine === one))) {
      expect([value, await said(value)]).toMatchObject([value, { ok: false, error: { kind: 'invalid' } }])
    }
    expect(store.todo(id)).toEqual(was)
  },
)
