// @vitest-environment jsdom
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { noteState } from '../../test/notes'
import { dayWords } from '../task-days'
import { buildDecorations } from './decorate'
import { chipsOf, CommentChipsWidget, commentDrawing, TaskChipsWidget } from './task-chips'

function drawn(marked: string): { hidden: string[]; tasks: number; comments: string[][] } {
  const state = noteState(marked)
  const { atomic, decorations } = buildDecorations(state)
  const hidden: string[] = []
  atomic.between(0, state.doc.length, (from, to) => void hidden.push(state.doc.sliceString(from, to)))
  let tasks = 0
  const comments: string[][] = []
  decorations.between(0, state.doc.length, (_from, _to, { spec }) => {
    if (spec.widget instanceof TaskChipsWidget) tasks++
    if (spec.widget instanceof CommentChipsWidget) comments.push([...spec.widget.chips])
  })
  return { hidden, tasks, comments }
}
const TASK = '- [ ] Call the bank [time:: 16:00] #admin ⏫ 📅 2026-10-06'
const COMMENT = '- [ ] Call the bank\n  - Called again [at:: 2026-10-06T09:30] [by:: Lu]\n\nwords'
beforeAll(() => vi.waitFor(() => expect(drawn(`${TASK}\n\nwords‸`).tasks).toBe(1)))
describe("a task's fields", () => {
  test('are hidden behind chips while the caret is elsewhere, the tag kept', () => {
    const { hidden } = drawn(`${TASK}\n\nwords‸`)
    expect(hidden).toEqual(expect.arrayContaining([' [time:: 16:00]', ' ⏫', ' 📅 2026-10-06']))
    expect(hidden.join('')).not.toContain('#admin')
  })
  test("are the source on the caret's line alone, and a task with no field draws nothing", () => {
    const { hidden, tasks } = drawn(`- [ ] Call m‸um 🔺\n${TASK}\n- [ ] Water the plants\n`)
    expect(tasks).toBe(1)
    expect(hidden.join('')).not.toContain('🔺')
    expect(hidden).toContain(' ⏫')
  })
})
describe('the chips', () => {
  const task = {
    text: 'x',
    status: ' ',
    done: false,
    cancelled: false,
    due: '2026-09-30',
    priority: 4 as const,
    remind: [],
    tags: [],
    dependsOn: [],
    fields: {},
  }
  test('say the day, the rule, the flag, the bell and the length, in that order', () => {
    const more = { due: '2026-10-06', time: '16:00', recurrence: 'every week', remind: [{ before: 15 }], duration: 90 }
    const chips = chipsOf({ ...task, ...more, priority: 1 }, '2026-10-01')
    expect(chips.map((chip) => chip.field)).toEqual(['date', 'recurrence', 'priority', 'remind', 'duration'])
    expect(chips[2]?.tone).toBe('p1')
    expect(chips[4]?.text).toBe('⏱ 1h30m')
  })
  test('mark a deadline gone by as overdue, and not a done one, and never a start date', () => {
    expect(chipsOf(task, '2026-10-01')).toEqual([])
    expect(chipsOf(task, '2026-10-01', 'deadline')[0]).toMatchObject({ field: 'deadline', tone: 'overdue' })
    expect(chipsOf({ ...task, done: true }, '2026-10-01', 'deadline')[0]?.tone).toBeUndefined()
    expect(chipsOf({ ...task, due: '2026-10-05' }, '2026-10-01')[0]?.tone).toBeUndefined()
  })
})
describe("a task's comment", () => {
  test('hides its when and its who like marks, and says them as quiet chips', () => {
    const { hidden, comments } = drawn(`${COMMENT}‸`)
    expect(hidden).toEqual(expect.arrayContaining([' [at:: 2026-10-06T09:30]', ' [by:: Lu]']))
    expect(comments).toEqual([[expect.any(String) as string, 'Lu']])
    expect(drawn(COMMENT.replace('Called', '‸Called')).hidden.join('')).not.toContain('[by:: Lu]')
  })
  test('reads its moment as a day and a time, and a task line draws none of it', () => {
    expect(commentDrawing('  - Done [at:: 2026-10-06T09:30]', '2026-10-06')?.chips).toEqual([
      dayWords('2026-10-06', '2026-10-06', '09:30'),
    ])
    expect(commentDrawing('- [ ] A task [at:: 2026-10-06]', '2026-10-06')).toBeNull()
    expect(commentDrawing('  - Nothing to say', '2026-10-06')).toBeNull()
  })
})
