import { renderMarkdown } from '@orden/markdown'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { sourceOf } from './sources'
import {
  clockOf,
  csvProject,
  type Fetch,
  isTodoistCsv,
  planOf,
  readTodoistAccount,
  readTodoistFiles,
  ruleOf,
  tagOf,
} from './todoist'

const NOW = new Date('2026-10-04T12:00:00Z')
const task = (id: string, project: string, content: string, more: object = {}) => ({
  ...{ id, project_id: project, section_id: null, parent_id: null, content, description: '', priority: 1 },
  ...{ labels: [], child_order: 1, checked: false, note_count: 0, ...more },
})
function served(answers: Record<string, unknown[][]>) {
  const asked: { url: string; auth: string }[] = []
  const get: Fetch = (url, init) => {
    asked.push({ url, auth: init.headers.Authorization ?? '' })
    const { pathname, searchParams } = new URL(url)
    const about = searchParams.get('task_id')
    const pages = answers[pathname.replace('/api/v1', '') + (about ? `?task_id=${about}` : '')] ?? [[]]
    const at = Number(searchParams.get('cursor') ?? 0)
    const page = { results: pages[at], items: pages[at], next_cursor: at + 1 < pages.length ? String(at + 1) : null }
    const status = init.headers.Authorization === 'Bearer wrong' ? 401 : 200
    return Promise.resolve({ ok: status === 200, status, json: () => Promise.resolve(page) })
  }
  return { get, asked }
}
function textOf(plan: ReturnType<typeof planOf>, path = plan.files[0]?.path): string {
  const found = plan.files.find((one) => one.path === path)
  return found?.kind === 'note' ? found.text : ''
}
const ACCOUNT = {
  '/projects': [
    [
      { id: 'p-in', name: 'Inbox', inbox_project: true, parent_id: null, is_shared: false },
      { id: 'p-work', name: 'Work', inbox_project: false, parent_id: null, is_shared: true },
    ],
    [
      { id: 'p-thesis', name: 'Thesis', parent_id: 'p-work', is_shared: false },
      { id: 'p-old', name: 'Old', is_archived: true },
    ],
  ],
  '/sections': [[{ id: 's-1', project_id: 'p-work', name: 'Errands', section_order: 1 }]],
  '/tasks': [
    [
      task('t-1', 'p-work', 'Call the bank', {
        description: 'Their number is on the card.',
        priority: 4,
        due: { date: '2026-10-06T16:00:00', string: 'Oct 6 4pm', is_recurring: false, lang: 'en' },
        deadline: { date: '2026-10-10', lang: 'en' },
        duration: { amount: 30, unit: 'minute' },
        labels: ['admin', 'phone calls'],
        note_count: 1,
        responsible_uid: 'u-2',
      }),
      task('t-2', 'p-work', 'Find the card', { parent_id: 't-1' }),
      task('t-3', 'p-work', 'Water the plants', {
        section_id: 's-1',
        priority: 2,
        due: { date: '2026-10-04', string: 'every! 3 days', is_recurring: true, lang: 'en' },
        child_order: 2,
      }),
      task('t-4', 'p-in', 'Renew the gym', {
        priority: 3,
        due: {
          date: '2026-10-08T07:00:00Z',
          string: 'every other tuesday starting oct 8',
          is_recurring: true,
          timezone: 'Europe/Zurich',
        },
      }),
    ],
  ],
  '/reminders': [
    [
      { id: 'r-1', item_id: 't-1', type: 'relative', minute_offset: 15 },
      { id: 'r-2', item_id: 't-1', type: 'absolute', due: { date: '2026-10-06T09:00:00' } },
    ],
  ],
  '/projects/p-work/collaborators': [[{ id: 'u-2', name: 'Lucile', email: 'l@example.com' }]],
  '/comments?task_id=t-1': [
    [
      {
        id: 'n-1',
        content: 'Asked at the counter',
        posted_at: '2026-10-01T10:00:00Z',
        file_attachment: { file_name: 'card.png', file_url: 'https://files.todoist.com/card.png' },
      },
    ],
  ],
  '/tasks/completed/by_completion_date': [
    [task('t-5', 'p-in', 'Pay rent', { checked: true, completed_at: '2026-10-01T08:00:00Z' })],
  ],
}
describe('from the account', () => {
  beforeEach(() => void vi.stubEnv('TZ', 'Europe/Zurich'))
  afterEach(() => void vi.unstubAllEnvs())
  const { get, asked } = served(ACCOUNT)
  test('every project a note, in its parent', async () => {
    const plan = planOf(await readTodoistAccount(get, 'secret', { completed: true, now: NOW }))
    expect(plan.files.map((one) => one.path)).toEqual(['Inbox.md', 'Work/Work.md', 'Work/Thesis.md'])
    expect(asked.every((one) => one.auth === 'Bearer secret')).toBe(true)
  })
  test('a task with all it carries, priority turned round, sub-task under it', async () => {
    const plan = planOf(await readTodoistAccount(get, 'secret', { now: NOW }))
    expect(textOf(plan, 'Work/Work.md')).toBe(
      [
        '- [ ] Call the bank [time:: 16:00] [duration:: 30m] [deadline:: 2026-10-10] [remind:: 15m, 2026-10-06 09:00] [assignee:: Lucile] #admin #phone-calls 🔺 🛫 2026-10-06',
        '  Their number is on the card.',
        '  2026-10-01: Asked at the counter [card.png](https://files.todoist.com/card.png)',
        '  - [ ] Find the card',
        '',
        '## Errands',
        '',
        '- [ ] Water the plants 🔼 🔁 every 3 days when done 🛫 2026-10-04',
        '',
      ].join('\n'),
    )
  })
  test('a fixed time in its zone, a rule with a start, done tasks if asked', async () => {
    const plan = planOf(await readTodoistAccount(get, 'secret', { completed: true, now: NOW }))
    expect(textOf(plan, 'Inbox.md')).toContain(
      '- [ ] Renew the gym [time:: 09:00 Europe/Zurich] ⏫ 🔁 every 2 weeks on Tuesday 🛫 2026-10-08',
    )
    expect(textOf(plan, 'Inbox.md')).toContain('- [x] Pay rent ✅ 2026-10-01')
    expect(plan.lost).toEqual([])
  })
  test('a token Todoist does not take says so, and nothing is planned', async () => {
    await expect(readTodoistAccount(get, 'wrong')).rejects.toThrow('Todoist did not take that token.')
  })
  const flat = served({
    '/projects': [[{ id: 'p-1', name: 'Home', description: 'Everything about the flat.' }]],
    '/tasks': [[task('t-1', 'p-1', 'Fix the tap', { note_count: 1 })]],
    '/reminders': [
      [
        { item_id: 't-1', type: 'relative', minute_offset: 30, is_deleted: false },
        { item_id: 't-1', type: 'relative', minute_offset: 45, is_deleted: true },
        {
          item_id: 't-1',
          type: 'absolute',
          due: { date: '2026-10-05T07:00:00.000000Z', timezone: 'Europe/Zurich' },
          is_deleted: false,
        },
      ],
    ],
    '/comments?task_id=t-1': [
      [
        {
          content: 'The plumber said',
          posted_at: '2026-10-02T03:00:00.000000Z',
          file_attachment: { resource_type: 'url', url: 'https://example.com/taps', title: 'Taps' },
        },
      ],
    ],
    '/tasks/completed/by_completion_date': [
      [task('t-2', 'p-gone', 'Pack the boxes', { checked: undefined, completed_at: '2026-10-01T02:00:00Z' })],
    ],
  }).get
  test("a project's description over its tasks, a link a comment points to, reminders that are still set at their zone's time", async () => {
    expect(textOf(planOf(await readTodoistAccount(flat, 'secret')), 'Home.md')).toBe(
      [
        'Everything about the flat.',
        '',
        '- [ ] Fix the tap [remind:: 30m, 2026-10-05 09:00]',
        '  2026-10-02: The plumber said [Taps](https://example.com/taps)',
        '',
      ].join('\n'),
    )
  })
  test('a done task is done though it does not say checked, and kept though its project was not read', async () => {
    const plan = planOf(await readTodoistAccount(flat, 'secret', { completed: true, now: NOW }))
    expect(textOf(plan, 'Todoist.md')).toBe('- [x] Pack the boxes ✅ 2026-10-01\n')
  })
  test("west of Greenwich, what was done and said in the evening has that evening's day, not the UTC day after it", async () => {
    vi.stubEnv('TZ', 'America/Los_Angeles')
    const plan = planOf(await readTodoistAccount(flat, 'secret', { completed: true, now: NOW }))
    expect(textOf(plan, 'Home.md')).toContain('  2026-10-01: The plumber said')
    expect(textOf(plan, 'Todoist.md')).toContain('- [x] Pack the boxes ✅ 2026-09-30')
  })
})
const CSV = [
  'TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE,DURATION,DURATION_UNIT,DEADLINE,DEADLINE_LANG',
  'task,Plan the launch @work,Everything for Monday,1,1,Evan (14781400),,2026-10-06,en,Europe/Zurich,60,minute,2026-10-09,en',
  'note,Remember the slides,,,,Evan (14781400),,,,,,,,',
  'task,Book the room,,4,2,Evan (14781400),Lucile (14781401),,en,,,,,',
  'section,Later,,,,,,,,,,,,',
  'task,Water the plants,,3,1,Evan (14781400),,every monday,en,,,,,',
  'task,Clean up,,4,1,Evan (14781400),,every other fortnight-ish,en,,,,,',
].join('\n')
describe('from a CSV', () => {
  test('is known by its header', () => {
    expect(isTodoistCsv(CSV)).toBe(true)
    expect(isTodoistCsv('Name,Status\nA,B\n')).toBe(false)
  })
  test('nests by indent, a section a heading, a note a comment, priorities as people count', () => {
    const plan = planOf(csvProject('Launch', CSV, 0))
    expect(plan.lost).toEqual(['Some repeating dates stay as words under their tasks'])
    expect(plan.files[0]?.path).toBe('Launch.md')
    expect(textOf(plan)).toBe(
      [
        '- [ ] Plan the launch #work [duration:: 1h] [deadline:: 2026-10-09] 🔺 🛫 2026-10-06',
        '  Everything for Monday',
        '  Remember the slides',
        '  - [ ] Book the room [assignee:: Lucile]',
        '',
        '## Later',
        '',
        '- [ ] Water the plants 🔼 🔁 every week on Monday',
        '- [ ] Clean up',
        '  Todoist: every other fortnight-ish',
        '',
      ].join('\n'),
    )
  })
  test('a backup zip of them: a project a file, the Inbox the inbox', async () => {
    const encoded = (text: string) => new TextEncoder().encode(text)
    const plan = await readTodoistFiles([
      sourceOf('Inbox [2203306140].csv', encoded(CSV)),
      sourceOf('Work [2203306141].csv', encoded(CSV)),
      sourceOf('readme.txt', encoded('not a project')),
    ])
    expect(plan.files.map((one) => one.path)).toEqual(['Inbox.md', 'Work.md'])
  })
  test("keeps what is said about the project and its sections, an attachment as a link, a duration in days, a rule's time", () => {
    const csv = [
      'TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE,DURATION,DURATION_UNIT,meta,DEADLINE,DEADLINE_LANG,IS_COLLAPSED',
      'meta,view_style=list,,,,,,,,,,,,,,',
      'note,A comment on the project,,,,,,,,,,,,,,',
      'section,Doing,What we are on now,,,,,,,,,,,,,FALSE',
      'note,A comment on the section,,,,,,,,,,,,,,',
      'task,Move the piano,,4,1,,,2026-10-06,en,,2,day,,,,',
      'note,"Quote: [[file {""file_name"":""quote (1).pdf"",""file_url"":""https://files.todoist.com/a/quote (1).pdf""}]]",,,,,,,,,,,,,,',
      'task,Clean the house,,4,1,,,every month @ 13:00,en,,,,,,,',
      'task,Take out the trash,,4,1,,,every friday at 7pm,en,,,,,,,',
      'task,Book it,,4,1,,,2026-02-30,en,,,,,,,',
    ].join('\r\n')
    const plan = planOf(csvProject('Moving', csv, 0))
    expect(textOf(plan)).toBe(
      [
        'A comment on the project',
        '',
        '## Doing',
        '',
        'What we are on now',
        '',
        'A comment on the section',
        '',
        '- [ ] Move the piano [duration:: 48h] 🛫 2026-10-06',
        '  Quote: [quote (1).pdf](<https://files.todoist.com/a/quote (1).pdf>)',
        '- [ ] Clean the house [time:: 13:00] 🔁 every month',
        '- [ ] Take out the trash [time:: 19:00] 🔁 every week on Friday',
        '- [ ] Book it',
        '  Todoist: 2026-02-30',
        '',
      ].join('\n'),
    )
  })
})
describe('a broken answer', () => {
  test('tasks whose parents go round in a circle are each written once, not lost', () => {
    const task = (id: string, parent: string) => ({
      id,
      project: 'p',
      parent,
      text: id,
      description: '',
      priority: 4 as const,
      labels: [],
      order: 1,
      remind: [],
      comments: [],
    })
    const plan = planOf({
      projects: [{ id: 'p', name: 'Loop', inbox: false }],
      sections: [],
      tasks: [task('A', 'B'), task('B', 'A'), task('C', 'C'), task('D', 'A')],
    })
    expect(textOf(plan)).toBe(['- [ ] A', '  - [ ] B', '  - [ ] D', '- [ ] C', ''].join('\n'))
  })
  test('reminders the plan does not have are none, and reminders that do not come stop the import', async () => {
    const refusing =
      (status: number): Fetch =>
      (url) => {
        const ok = !url.includes('/reminders')
        return Promise.resolve({ ok, status: ok ? 200 : status, json: () => Promise.resolve({ results: [] }) })
      }
    expect((await readTodoistAccount(refusing(403), 'secret')).tasks).toEqual([])
    await expect(readTodoistAccount(refusing(500), 'secret')).rejects.toThrow('Todoist could not be reached.')
  })
  test('an answer that is not JSON is Todoist not being reached', async () => {
    const page: Fetch = () =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.reject(new SyntaxError('Unexpected token <')),
      })
    await expect(readTodoistAccount(page, 'secret')).rejects.toThrow('Todoist could not be reached.')
  })
})
describe('words that look like something else', () => {
  test('a checkbox in a description or a comment is no task, and a description opening with --- no properties', () => {
    const plan = planOf({
      projects: [{ id: 'p', name: 'Lists', inbox: false, about: ['---\nfrom the old list\n---'] }],
      sections: [],
      tasks: [
        {
          id: 't',
          project: 'p',
          text: 'Shop',
          description: '- [ ] milk\n* [x] bread',
          priority: 4,
          labels: [],
          order: 1,
          remind: [],
          comments: [{ text: '1. [ ] eggs' }],
        },
      ],
    })
    expect(textOf(plan)).toBe(
      [
        '',
        '---',
        'from the old list',
        '---',
        '',
        '- [ ] Shop',
        '  - \\[ ] milk',
        '  * \\[x] bread',
        '  1. \\[ ] eggs',
        '',
      ].join('\n'),
    )
  })
  test('a tag in what a task, a comment, a section or an assignee says stays words, since Todoist shows it as text', () => {
    const img = '<img src=https://t.example/p.gif>'
    const plan = planOf({
      projects: [{ id: 'p', name: 'Lists', inbox: false, about: [`About ${img}`] }],
      sections: [{ id: 's', project: 'p', name: 'Room <style>body{}</style>', order: 1, about: [img] }],
      tasks: [
        {
          id: 't',
          project: 'p',
          section: 's',
          text: `Shop **now** ${img}`,
          description: `- [ ] milk ${img}`,
          priority: 4,
          labels: [],
          order: 1,
          repeats: `every blue moon ${img}`,
          assignee: 'Eve <iframe src=https://t.example/>',
          remind: [],
          comments: [
            { text: `Seen ${img}\n<style>p{}</style>`, at: '2026-10-01' },
            { text: `[a ${img}](<https://t.example/a b.pdf>)` },
          ],
        },
      ],
    })
    const text = textOf(plan)
    expect(text).not.toMatch(/(?<!\\)<\/?(img|style|iframe)/)
    expect(text).toContain('Shop **now** \\<img src=https://t.example/p.gif>')
    expect(text).toContain('## Room \\<style>')
    expect(text).toContain('  - \\[ ] milk \\<img')
    expect(text).toContain('[assignee:: Eve \\<iframe')
    expect(text).toContain('  [a \\<img src=https://t.example/p.gif>](<https://t.example/a b.pdf>)')
  })
  test("a backslash in front of a tag in an attachment's name is still one backslash", () => {
    const csv = [
      'TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,AUTHOR,RESPONSIBLE,DATE,DATE_LANG,TIMEZONE,DURATION,DURATION_UNIT,meta,DEADLINE,DEADLINE_LANG,IS_COLLAPSED',
      'task,Move the piano,,4,1,,,,,,,,,,,',
      'note,"[[file {""file_name"":""a\\\\<b> [c].pdf"",""file_url"":""https://files.todoist.com/a.pdf""}]]",,,,,,,,,,,,,,',
    ].join('\r\n')
    const text = textOf(planOf(csvProject('Moving', csv, 0)))
    expect(text).toContain('  [a\\\\\\<b> \\[c\\].pdf](https://files.todoist.com/a.pdf)')
    expect(renderMarkdown(text)).toContain('>a\\&lt;b&gt; [c].pdf</a>')
  })
})
describe('the words', () => {
  test("Todoist's rules in the Tasks plugin's words", () => {
    expect(ruleOf('every day')).toBe('every day')
    expect(ruleOf('every! 2 weeks')).toBe('every 2 weeks when done')
    expect(ruleOf('every other week')).toBe('every 2 weeks')
    expect(ruleOf('every workday')).toBe('every weekday')
    expect(ruleOf('every 3rd friday')).toBeNull()
  })
  test('a rule said at a time, the time apart', () => {
    expect(clockOf('every day at 9am')).toEqual({ time: '09:00', rest: 'every day' })
    expect(clockOf('every mon @ 13:30')).toEqual({ time: '13:30', rest: 'every mon' })
    expect(clockOf('every day at 12am')).toEqual({ time: '00:00', rest: 'every day' })
    expect(clockOf('every 3 days')).toEqual({ rest: 'every 3 days' })
    expect(ruleOf('every weekday at 10:00')).toBe('every weekday')
  })
  test('a label as a tag', () => {
    expect(tagOf('phone calls')).toBe('phone-calls')
    expect(tagOf('@urgent!')).toBe('urgent')
  })
})
