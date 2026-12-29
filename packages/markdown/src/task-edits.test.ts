import { expect, test } from 'vitest'
import { changedTask, lastDateTaken, taskLine, type TaskChange, writeTask } from './task-edits'
import { readTask } from './task-line'

const CANONICAL = [
  '- [ ] #task Has a created date ➕ 2023-04-13',
  '- [ ] #task Has a scheduled date ⏳ 2023-04-14',
  '- [ ] #task Has a start date 🛫 2023-04-15',
  '- [ ] #task Has a due date 📅 2023-04-16',
  '- [x] #task Has a done date ✅ 2023-04-17',
  '- [-] #task Has a cancelled date ❌ 2023-04-18',
  '- [ ] #task Lowest priority ⏬',
  '- [ ] #task Low priority 🔽',
  '- [ ] #task Normal priority',
  '- [ ] #task Medium priority 🔼',
  '- [ ] #task High priority ⏫',
  '- [ ] #task Highest priority 🔺',
  '- [ ] #task Is a recurring task 🔁 every day when done',
  '- [ ] #task Keep this task when done too 🏁 keep',
  '- [ ] #task Remove this task when done 🏁 delete',
  '- [ ] #task Remove completed instance of this recurring task when done 🔁 every day 🏁 delete',
  '- [ ] #task do this first 🆔 dcf64c',
  '- [ ] #task do this after first and some other task ⛔ dcf64c,0h17ye',
  '- [ ] take out the trash 🔁 every Sunday 📅 2021-05-02',
  '- [x] take out the trash 🔁 every Sunday 📅 2021-04-25 ✅ 2021-04-24',
  '- [ ] take out the trash 🔁 every Sunday ➕ 2023-03-10 📅 2021-05-02',
  '- [ ] Mow the lawn 🔁 every 2 weeks ⏳ 2021-11-11 📅 2021-11-13',
  '- [ ] do stuff 🔁 every month on the last 📅 2022-06-30',
  '- [ ] Call the bank about the card [time:: 16:00] [remind:: 15m] #admin ⏫ 📅 2026-10-06',
  '- [ ] Water the plants 🔁 every 3 days when done 📅 2026-10-04',
  '- [x] Water the plants 🔁 every 3 days when done 📅 2026-10-01 ✅ 2026-10-01',
  '- [/] Draft the talk [duration:: 2h] [deadline:: 2026-10-20] ⏳ 2026-10-08',
  '- [-] Renew the gym ❌ 2026-09-30',
  '- [ ] Review [time:: 09:30 Europe/Zurich] [assignee:: Lucile] #work 🆔 a1 ⛔ b2,c3 🔺 🔁 every weekday ➕ 2026-10-01 🛫 2026-10-02 ⏳ 2026-10-03 📅 2026-10-04 ^blk',
]
const fieldsOf = (line: string) => {
  const found = readTask(line)
  if (!found) throw new Error('not a task')
  return found
}
test.each(CANONICAL)('is written back as it is, and takes no edit to say what it says: %s', (line) => {
  const fields = fieldsOf(line)
  expect(taskLine(fields)).toBe(line)
  expect([writeTask(line, {}), writeTask(line, fields)]).toEqual([[], []])
})
const CHANGES: [string, TaskChange, string][] = [
  ['- [ ] a', { due: '2026-10-06' }, '- [ ] a 📅 2026-10-06'],
  ['- [ ] a 📅 2026-10-06', { due: '2026-10-07' }, '- [ ] a 📅 2026-10-07'],
  ['- [ ] a 📅 2026-10-06', { due: null }, '- [ ] a'],
  ['- [ ] a 📅 2026-10-06', { priority: 2 }, '- [ ] a ⏫ 📅 2026-10-06'],
  ['- [ ] a ⏫ 📅 2026-10-06', { priority: 1 }, '- [ ] a 🔺 📅 2026-10-06'],
  ['- [ ] a ⏫ 📅 2026-10-06', { priority: 4 }, '- [ ] a 📅 2026-10-06'],
  ['- [ ] a ⏫ 📅 2026-10-06', { priority: null }, '- [ ] a 📅 2026-10-06'],
  ['- [ ] a 📅 2026-10-06', { scheduled: '2026-10-05' }, '- [ ] a ⏳ 2026-10-05 📅 2026-10-06'],
  ['- [ ] a 📅 2026-10-06', { time: '16:00' }, '- [ ] a [time:: 16:00] 📅 2026-10-06'],
  ['- [ ] a #x 📅 2026-10-06', { time: '16:00' }, '- [ ] a [time:: 16:00] #x 📅 2026-10-06'],
  ['- [ ] a [time:: 16:00]', { time: '09:30' }, '- [ ] a [time:: 09:30]'],
  ['- [ ] a [time:: 16:00]', { zone: 'Europe/Zurich' }, '- [ ] a [time:: 16:00 Europe/Zurich]'],
  ['- [ ] a [time:: 16:00] 📅 2026-10-06', { time: null }, '- [ ] a 📅 2026-10-06'],
  ['- [ ] a', { duration: 90, remind: [{ before: 15 }] }, '- [ ] a [duration:: 1h30m] [remind:: 15m]'],
  ['- [ ] a', { deadline: '2026-10-20', assignee: 'Lucile' }, '- [ ] a [deadline:: 2026-10-20] [assignee:: Lucile]'],
  ['- [ ] a', { done: true, completed: '2026-10-04' }, '- [x] a ✅ 2026-10-04'],
  ['- [x] a ✅ 2026-10-04', { done: false, completed: null }, '- [ ] a'],
  ['- [ ] a 📅 2026-10-06', { cancelled: true, cancelledOn: '2026-10-04' }, '- [-] a 📅 2026-10-06 ❌ 2026-10-04'],
  ['- [ ] a 📅 2026-10-06', { status: '/' }, '- [/] a 📅 2026-10-06'],
  ['- [ ] a 📅 2026-10-06', { recurrence: 'every week' }, '- [ ] a 🔁 every week 📅 2026-10-06'],
  ['- [ ] a 🔁 every week 📅 2026-10-06', { recurrence: null }, '- [ ] a 📅 2026-10-06'],
  ['- [ ] a 📅 2026-10-06', { text: 'buy milk' }, '- [ ] buy milk 📅 2026-10-06'],
  ['- [ ] a #x 📅 2026-10-06', { text: 'b' }, '- [ ] b #x 📅 2026-10-06'],
  ['- [ ] a 📅 2026-10-06', { tags: ['admin'] }, '- [ ] a #admin 📅 2026-10-06'],
  ['- [ ] a #admin 📅 2026-10-06', { tags: [] }, '- [ ] a 📅 2026-10-06'],
  ['- [ ] call #mum today', { tags: [] }, '- [ ] call today'],
  ['- [ ] a 📅 2026-10-06 ^blk', { priority: 3 }, '- [ ] a 🔼 📅 2026-10-06 ^blk'],
  ['- [ ] a ^blk', { due: '2026-10-06' }, '- [ ] a 📅 2026-10-06 ^blk'],
  ['- [ ] a', { id: 'x1', dependsOn: ['y2'] }, '- [ ] a 🆔 x1 ⛔ y2'],
  ['- [ ] a 📅 2026-10-06 ⏫', { start: '2026-10-01' }, '- [ ] a 🛫 2026-10-01 📅 2026-10-06 ⏫'],
  ['- [ ] a  [due:: 2026-10-06]', { priority: 2 }, '- [ ] a  [priority:: high] [due:: 2026-10-06]'],
  ['- [ ] a  [due:: 2026-10-06]', { due: '2026-10-07' }, '- [ ] a  [due:: 2026-10-07]'],
  ['- [ ] a  [priority:: high]', { priority: 1 }, '- [ ] a  [priority:: highest]'],
  ['- [ ] a [effort:: big] 📅 2026-10-06', { due: null }, '- [ ] a [effort:: big]'],
  ['- [ ] a [effort:: big]', { fields: { effort: 'small' } }, '- [ ] a [effort:: small]'],
  ['- [ ] a [effort:: big]', { fields: {} }, '- [ ] a'],
  ['- [ ] a [assignee:: Lucile] b', { text: 'c' }, '- [ ] c [assignee:: Lucile]'],
  ['- [ ] a [assignee:: Lucile] b', { text: 'c', assignee: 'Emil' }, '- [ ] c [assignee:: Emil]'],
  ['- [ ] ', { due: '2026-10-06' }, '- [ ] 📅 2026-10-06'],
  ['  * [ ] nested', { due: '2026-10-06' }, '  * [ ] nested 📅 2026-10-06'],
  ...[
    '- [ ] #a [due:: 2026-10-01] Buy milk',
    '- [ ] [due:: 2026-10-01] #a Buy milk',
    '- [ ] #a [k:: v] Buy milk',
    '- [ ] [k:: v] #a Buy milk',
  ].map((line): [string, TaskChange, string] => [line, { tags: [], due: null, fields: {} }, '- [ ] Buy milk']),
  ['- [ ] a 📅 2026-10-01 📅 2026-10-05', { due: '2026-11-01' }, '- [ ] a 📅 2026-10-01 📅 2026-11-01'],
  ['- [ ] a 📅 2026-10-01 📅 2026-10-05', { due: null }, '- [ ] a'],
  ['- [ ] 📅 2026-10-01 📅 2026-10-05', { due: null }, '- [ ] '],
  ['- [ ] [deadline:: 2026-10-10] word [deadline:: 2026-10-10]', { deadline: null }, '- [ ] word'],
  ['- [ ] (time:: 09:00) word [time:: 10:00]', { time: null }, '- [ ] word'],
  ['- [ ] a [due:: 2026-10-06T10:00]', { due: '2026-10-13' }, '- [ ] a [due:: 2026-10-13T10:00]'],
  ['- [ ] a [due:: 2026-10-06 10:00] b', { due: '2026-10-13' }, '- [ ] a [due:: 2026-10-13 10:00] b'],
  ['- [ ] a #x #x', { tags: [] }, '- [ ] a'],
  ['- [ ] #x a #x', { tags: [] }, '- [ ] a'],
  ['- [ ] #x #x a b', { tags: [] }, '- [ ] a b'],
  ['- [ ] a #x b #x c', { tags: [] }, '- [ ] a b c'],
  ['- [ ] Buy #milk now', { text: 'Buy now', tags: ['milk'] }, '- [ ] Buy now #milk'],
  ['- [ ] Buy #milk now #shop', { text: 'Get #milk', tags: ['milk', 'shop'] }, '- [ ] Get #milk #shop'],
  ['- [ ] Buy #milk now', { text: 'Buy now', tags: [] }, '- [ ] Buy now'],
  ['- [ ] #work', { text: 'Call Bob' }, '- [ ] Call Bob #work'],
  ['- [ ] 📅 2026-10-06', { text: 'Call Bob' }, '- [ ] Call Bob 📅 2026-10-06'],
  ['- [ ]', { text: 'Call Bob' }, '- [ ] Call Bob'],
  ['- [ ] a ⏫ 📅 2026-10-06', { remind: [{ before: 15 }], tags: ['x'] }, '- [ ] a [remind:: 15m] #x ⏫ 📅 2026-10-06'],
  ['- [ ] Pay [toString:: 1]', { fields: {} }, '- [ ] Pay'],
  ['- [ ] Pay [toString:: 1]', { fields: { toString: '2' } }, '- [ ] Pay [toString:: 2]'],
  ['- [ ] Pay', { fields: { constructor: '1' } }, '- [ ] Pay [constructor:: 1]'],
  ['- [ ] run `git tag #v2`', { text: 'run `git tag #v2` extra' }, '- [ ] run `git tag #v2` extra'],
  ['- [ ] run `a #foo` now #foo', { tags: [] }, '- [ ] run `a #foo` now'],
  ['- [ ] Pay 🔁 every month 📅 2026-10-01', { due: null }, '- [ ] Pay'],
  ['- [ ] Pay 🔁 every month 📅 2026-10-01', { due: '' }, '- [ ] Pay'],
  ['- [ ] Pay [time:: 09:00] [repeat:: every month] [deadline:: 2026-10-01]', { deadline: null }, '- [ ] Pay'],
  ['- [ ] Pay 🔁 every month 🛫 2026-09-28 📅 2026-10-01', { due: null }, '- [ ] Pay 🔁 every month 🛫 2026-09-28'],
  ['- [ ] Pay 🔁 every week 📅 2026-10-01', { due: null, recurrence: 'every day' }, '- [ ] Pay 🔁 every day'],
  [
    '- [ ] Pay 🔁 every week 📅 2026-10-01',
    { due: undefined, priority: 2 } as unknown as TaskChange,
    '- [ ] Pay ⏫ 🔁 every week 📅 2026-10-01',
  ],
  [
    '- [ ] Pay [repeat:: every week when done] [time:: 09:00]',
    { priority: 1 },
    '- [ ] Pay [priority:: highest] [repeat:: every week when done] [time:: 09:00]',
  ],
  ['- [ ] Fix ⏫ 📅 2026-01-02 #123', { text: 'Mend #123' }, '- [ ] Mend #123 ⏫ 📅 2026-01-02'],
  ['- [ ] Fix ⏫ #123 📅 2026-01-02', { text: 'Mend' }, '- [ ] Mend ⏫ 📅 2026-01-02'],
  ['- [ ] Fix ⏫ 📅 2026-01-02 #123', { due: null }, '- [ ] Fix ⏫ #123'],
  ['- [ ] Fix #123', { due: '2026-01-02', time: '09:00' }, '- [ ] Fix #123 [time:: 09:00] 📅 2026-01-02'],
  ['- [ ] Fix #a; ⏫', { tags: [] }, '- [ ] Fix; ⏫'],
  ['- [ ] x⏫ 📅 2026-01-02', { tags: ['new'] }, '- [ ] x #new ⏫ 📅 2026-01-02'],
  ['- [ ] x ⏫ 📅 2026-01-02', { tags: ['new'] }, '- [ ] x #new ⏫ 📅 2026-01-02'],
]
test.each(CHANGES)('%s with %o is %s, in edits that never overlap', (line, change, after) => {
  expect(changedTask(line, change)).toBe(after)
  const edits = writeTask(line, change)
  for (const [at, edit] of edits.entries()) expect(edit.to).toBeLessThanOrEqual(edits[at + 1]?.from ?? line.length)
})
test('a change touches only the characters that change, and no line that is not a task', () => {
  const day = { from: 13, to: 23, insert: '2026-10-07' }
  expect(writeTask('- [ ] a ⏫ 📅 2026-10-06', { due: '2026-10-07' })).toEqual([day])
  expect(writeTask('- [ ] a', { done: true })).toEqual([{ from: 3, to: 4, insert: 'x' }])
  expect(writeTask('- a', { due: '2026-10-06' })).toEqual([])
})
test('the last date of a task is taken where the change leaves none', () => {
  expect(lastDateTaken(fieldsOf('- [ ] Pay 🔁 every week 📅 2026-10-01'), { due: null })).toBe(true)
})
