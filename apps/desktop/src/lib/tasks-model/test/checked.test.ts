import { expect, test } from 'vitest'
import { checkedPatch, type Todo, type TodoPatch } from '../src/todo'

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
test.each(Object.entries(TAKES))('%s takes what its type allows, and refuses null where it does not', (key, takes) => {
  const said = (value: unknown) => checkedPatch({ [key]: value })
  for (const value of takes) expect(said(value)).toEqual({ ok: true, value: { [key]: value } })
  for (const value of [{}, [null], NaN]) expect([value, said(value).ok]).toEqual([value, false])
  expect(said(null).ok).toBe(takes.some((one) => one === null))
})
