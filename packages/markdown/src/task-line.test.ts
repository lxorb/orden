import { describe, expect, test } from 'vitest'
import { linearly } from '../../../scripts/growth'
import { readDuration, readRemind, readTask, readTime, taskWords, type TaskFields } from './task-line'

const LINES: [string, { [Key in keyof TaskFields]?: TaskFields[Key] | undefined }][] = [
  ['- [ ] #task Has a created date ➕ 2023-04-13', { created: '2023-04-13', text: '#task Has a created date' }],
  ['- [ ] #task Has a scheduled date ⏳ 2023-04-14', { scheduled: '2023-04-14' }],
  ['- [ ] #task Has a start date 🛫 2023-04-15', { start: '2023-04-15' }],
  ['- [ ] #task Has a due date 📅 2023-04-16', { due: '2023-04-16' }],
  ['- [x] #task Has a done date ✅ 2023-04-17', { completed: '2023-04-17', done: true }],
  ['- [-] #task Has a cancelled date ❌ 2023-04-18', { cancelledOn: '2023-04-18', cancelled: true }],
  ['- [ ] #task Lowest priority ⏬', { priority: 6 }],
  ['- [ ] #task Low priority 🔽', { priority: 5 }],
  ['- [ ] #task Normal priority', { priority: 4 }],
  ['- [ ] #task Medium priority 🔼', { priority: 3 }],
  ['- [ ] #task High priority ⏫', { priority: 2 }],
  ['- [ ] #task Highest priority 🔺', { priority: 1 }],
  ['- [ ] #task Is a recurring task 🔁 every day when done', { recurrence: 'every day when done' }],
  ['- [ ] #task Keep this task when done too 🏁 keep', { onCompletion: 'keep' }],
  [
    '- [ ] #task Remove completed instance of this recurring task when done 🔁 every day 🏁 delete',
    { recurrence: 'every day', onCompletion: 'delete' },
  ],
  ['- [ ] #task do this first 🆔 dcf64c', { id: 'dcf64c' }],
  ['- [ ] #task do this after first and some other task ⛔ dcf64c,0h17ye', { dependsOn: ['dcf64c', '0h17ye'] }],
  ['- [ ] #task Has a created date  [created:: 2023-04-13]', { created: '2023-04-13' }],
  ['- [x] #task Has a done date  [completion:: 2023-04-17]', { completed: '2023-04-17' }],
  ['- [-] #task Has a cancelled date  [cancelled:: 2023-04-18]', { cancelledOn: '2023-04-18' }],
  ['- [ ] #task High priority  [priority:: high]', { priority: 2 }],
  ['- [ ] #task Is a recurring task [repeat:: every day when done]', { recurrence: 'every day when done' }],
  [
    '- [ ] #task Remove completed instance of this recurring task when done  [repeat:: every day]  [onCompletion:: delete]',
    { recurrence: 'every day', onCompletion: 'delete' },
  ],
  [
    '- [ ] #task do this after first and some other task  [dependsOn:: dcf64c,0h17ye]',
    { dependsOn: ['dcf64c', '0h17ye'] },
  ],
  [
    '- [ ] take out the trash 🔁 every Sunday 📅 2021-04-25',
    { text: 'take out the trash', recurrence: 'every Sunday', due: '2021-04-25' },
  ],
  [
    '- [x] take out the trash 🔁 every Sunday 📅 2021-04-25 ✅ 2021-04-24',
    { recurrence: 'every Sunday', due: '2021-04-25', completed: '2021-04-24' },
  ],
  [
    '-   [ ] Mow the lawn 🔁 every 2 weeks ⏳ 2021-10-28 📅 2021-10-30',
    {
      text: 'Mow the lawn',
      recurrence: 'every 2 weeks',
      scheduled: '2021-10-28',
      due: '2021-10-30',
    },
  ],
  [
    '- [ ] Call [time:: 16:00] [remind:: 15m] #admin ⏫ 📅 2026-10-06',
    { text: 'Call', time: '16:00', remind: [{ before: 15 }], tags: ['admin'], priority: 2, due: '2026-10-06' },
  ],
  [
    '- [x] a 🔁 every 3 days when done 📅 2026-10-01 ✅ 2026-10-01',
    { done: true, recurrence: 'every 3 days when done', completed: '2026-10-01' },
  ],
  [
    '- [/] a [duration:: 2h] [deadline:: 2026-10-20] ⏳ 2026-10-08',
    { status: '/', done: false, duration: 120, deadline: '2026-10-20', scheduled: '2026-10-08' },
  ],
  ['- [-] a ❌ 2026-09-30', { cancelled: true, done: false }],
  ['- [>] forwarded', { status: '>', done: false, cancelled: false }],
  ['- [ ] a 📅 2026-10-06 ⏫ 🛫 2026-10-01', { due: '2026-10-06', priority: 2, start: '2026-10-01', text: 'a' }],
  ['- [ ] a 📆 2026-10-06', { due: '2026-10-06' }],
  ['- [ ] a 🗓 2026-10-06', { due: '2026-10-06' }],
  ['- [ ] a ⌛ 2026-10-06', { scheduled: '2026-10-06' }],
  ['- [ ] a ⏫\ufe0f', { priority: 2 }],
  ['- [ ] a 📅\ufe0f 2026-10-06', { due: '2026-10-06' }],
  ['- [ ] pay 📅 2026-10-06 the rent', { due: undefined, text: 'pay 📅 2026-10-06 the rent' }],
  ['- [ ] a 📅 2026-02-30', { due: undefined }],
  [
    '- [ ] #work call #mum about #home/garden 📅 2026-10-06 #later',
    { tags: ['work', 'mum', 'home/garden', 'later'], text: '#work call #mum about' },
  ],
  ['- [ ] a 📅 2026-10-06 ^abc-1', { block: 'abc-1', due: '2026-10-06' }],
  [
    '- [ ] Review [assignee:: Lucile] the PR [effort:: big] (due:: 2026-10-06)',
    { text: 'Review the PR', assignee: 'Lucile', due: '2026-10-06', fields: { effort: 'big' } },
  ],
  [
    '- [ ] call mom [remind:: 15m] tomorrow [time:: 10:00] 🛫 2026-10-06',
    { text: 'call mom tomorrow', remind: [{ before: 15 }], fields: {} },
  ],
  ['- [ ] a [priority:: high] b', { priority: 2, fields: {} }],
  ['- [ ] a [dependsOn:: x1, y2] b', { dependsOn: ['x1', 'y2'], fields: {} }],
  ['- [ ] x ⛔ a , b,c  ', { dependsOn: ['a', 'b', 'c'] }],
  [`- [ ] x ⛔ a${' , a'.repeat(40)} !`, { dependsOn: [] }],
  ['- [ ] a [remind:: 1h] b [remind:: 15m]', { remind: [{ before: 15 }], fields: { remind: '1h' } }],
  ['- [ ] a [due:: someday]', { due: undefined, fields: { due: 'someday' } }],
  ['- [ ] a [time:: 16:00 Europe/Zurich]', { time: '16:00', zone: 'Europe/Zurich' }],
  ['- [ ] a [priority:: constructor]', { priority: 4, fields: { priority: 'constructor' } }],
  ['- [ ] a [constructor:: 1] [toString:: 3]', { fields: { constructor: '1', toString: '3' } }],
  [`- [ ] x [a::${' '.repeat(10_000)}y  ]`, { fields: { a: 'y' } }],
  ['- [ ] x [a:: [b] (c:: d [e:: f]', { fields: { a: '[b', e: 'f' } }],
  ['- [ ] a \\[due:: 2026-01-01\\]', { due: undefined, fields: {}, text: 'a \\[due:: 2026-01-01\\]' }],
  ['- [ ] buy (before work [due:: 2026-05-06])', { due: '2026-05-06' }],
  ['- [ ] buy [before (due:: 2026-05-06)]', { due: '2026-05-06' }],
  ['- [ ] buy (due:: 2026-05-06)', { due: '2026-05-06' }],
  ['- [ ] buy [due:: 2026-05-06]', { due: '2026-05-06' }],
  ['- [ ] `[due:: 2026-01-01]` x', { due: undefined, fields: {}, text: '`[due:: 2026-01-01]` x' }],
  ['- [ ] run `git tag #v2`', { tags: [], text: 'run `git tag #v2`' }],
  ['- [ ] run `a #foo` now', { tags: [] }],
  ['- [ ] `#a` #b `#c` #d', { tags: ['b', 'd'] }],
  ['- [ ] Fix bug #123', { text: 'Fix bug #123', tags: [] }],
  ['- [ ] Fix ⏫ 📅 2026-01-02 #123 #a', { text: 'Fix #123', tags: ['a'], due: '2026-01-02', priority: 2 }],
  ['- [ ] #12 Fix #a;b ⏫', { text: '#12 Fix #a;b', tags: ['a'], priority: 2 }],
]
test.each(LINES)('%s', (line, expected) => {
  const task = readTask(line)
  if (!task) throw new Error('no task')
  expect(Object.fromEntries(Object.keys(expected).map((key) => [key, task[key as keyof TaskFields]]))).toEqual(expected)
})
test('a line that is no task, and a field called __proto__', () => {
  expect([readTask('- buy milk'), readTask('a [x] in a sentence')]).toEqual([null, null])
  expect(Object.entries(readTask('- [ ] a [__proto__:: 2]')?.fields ?? {})).toEqual([['__proto__', '2']])
})
describe("the values of Orden's fields", () => {
  test.each([
    ['45m', 45],
    ['2h', 120],
    ['1h30m', 90],
    ['1h 30m', 90],
    ['1.5h', 90],
    ['90 min', 90],
    ['90', 90],
    ['1,5 Std', 90],
  ])('duration %s is %i minutes', (written, minutes) => {
    expect(readDuration(written)).toBe(minutes)
  })
  test('a duration that is not one; times; a zone with digits in its name', () => {
    expect(readDuration('soon')).toBeNull()
    expect(readDuration('')).toBeNull()
    expect(readTime('9:05')).toEqual({ time: '09:05' })
    expect(readTime('24:00')).toBeNull()
    expect(readTime('16:00:30')).toEqual({ time: '16:00' })
    expect(readTime('16:00 Etc/GMT+5')).toEqual({ time: '16:00', zone: 'Etc/GMT+5' })
    expect(readTime('16:00 EST5EDT')).toEqual({ time: '16:00', zone: 'EST5EDT' })
  })
  test('reminders: before, at a time on the day, at a moment', () => {
    expect(readRemind('15m, 1h, 1d, 9:00, 2026-10-06 09:00')).toEqual([
      { before: 15 },
      { before: 60 },
      { before: 1440 },
      { time: '09:00' },
      { at: '2026-10-06', time: '09:00' },
    ])
    expect(readRemind('whenever')).toBeNull()
  })
})
describe('a line built to make the reader backtrack', () => {
  const quick = (line: (size: number) => string, size: number) => linearly((one) => readTask(line(one)), size)
  test('is read in linear time', () => {
    quick((n) => `- [ ] x ⛔ a${' '.repeat(n)} !`, 100_000)
    quick((n) => `- [ ] x 🔁${' '.repeat(n)}#`, 100_000)
    quick((n) => `- [ ] x [a::${' '.repeat(n)}x`, 100_000)
    quick((n) => `- [ ] x ${'[a:: '.repeat(n)}`, 20_000)
    quick((n) => `- [ ] x ${'(a:: '.repeat(n)}`, 20_000)
    quick((n) => `- [ ] x ${'[a:: '.repeat(n)}] (b:: c)`, 20_000)
  }, 60_000)
})
test('words written as a task read back as the words, with no field and no tag', () => {
  const said = 'Plan #tips [due:: 2026-11-01] (priority:: high) 📅 2026-11-01 ⏫ 🔁 every month'
  const task = readTask(`- [ ] ${taskWords(said)}`)
  expect([task?.tags, task?.due, task?.recurrence, task?.fields]).toEqual([[], undefined, undefined, {}])
  expect(task?.text.replace(/\u2060/g, '').replace(/\\(.)/g, '$1')).toBe(said)
})
test.each([
  ['use `std::move` on `x #b` now', 'use `std::move` on `x #b` now'],
  ['`a` #b [due:: 2026-01-01]', '`a` \\#b [due:\\: 2026-01-01]'],
  ['see https://example.com/a::b', 'see https://example.com/a::b'],
])('%s as a task is %s', (said, written) => {
  expect(taskWords(said)).toBe(written)
})
