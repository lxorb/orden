import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { call, signIn, testEnv, type TestEnv, toolSays, rpc } from './harness'
import { running } from './room'
import { type InboxPage, inboxPageOf, inboxStamp } from '@orden/sync-core'
import { doneCopyId } from '@orden/bases'

let env: TestEnv
let token: string
let space: string
const today = '2026-12-12'
beforeEach(async () => {
  vi.setSystemTime(new Date(`${today}T12:00:00.000Z`))
  env = testEnv()
  env.ROOMS = running(env).ROOMS
  token = await signIn(env, 'a@b.dev')
  const created = await call(env, '/v1/spaces', { token, body: { name: 'Work' } })
  space = created.json.space.id
  const notes: [string, string][] = [
    [
      'Thesis.md',
      `# Thesis\n- [ ] Write the intro #writing ⏫ 📅 ${today}\n  - [ ] Outline\n- [ ] Read 🔁 every day 📅 ${today}\n`,
    ],
    ['Shop.md', '# Shop\n- [ ] Milk\n'],
    ['Books/Dune.md', '---\nstatus: reading\n---\n'],
  ]
  for (const [path, content] of notes) {
    await call(env, `/v1/spaces/${space}/notes`, { token, body: { path, content } })
  }
})
afterEach(() => vi.useRealTimers())
async function baseFile(path: string, yaml: string) {
  const hash = 'b'.repeat(64)
  await env.NOTES.put(`blobs/${hash}`, yaml)
  env.db
    .prepare(
      `insert into notes (id, space_id, path, seq, version, updated_at, deleted, size, hash, kind)
       values ('base-1', ?, ?, 99, 1, 1, 0, ?, ?, 'file')`,
    )
    .run(space, path, yaml.length, hash)
}
async function connector(readOnly = false): Promise<string> {
  const made = await call(env, '/v1/mcp/token', { token, body: { readOnly } })
  return made.json.token
}
const tool = (key: string, name: string, args?: Record<string, unknown>) => toolSays(env, key, name, args)
async function json(key: string, name: string, args: Record<string, unknown> = {}) {
  return JSON.parse(await tool(key, name, args)) as Record<string, unknown> & {
    todos: { id: string; title: string; rev: string; repeat?: string | null }[]
  }
}
async function basesTurned(on: boolean) {
  await call(env, '/v1/settings', {
    method: 'PATCH',
    token,
    body: { hiddenKinds: on ? ['experimental', 'experimental-bases'] : null },
  })
}
const read = async (key: string, path: string) => tool(key, 'read_note', { space: 'Work', path })
describe('the todos, with Orden closed', () => {
  test('a todo added, listed, changed and ticked through the connector, never a note', async () => {
    const key = await connector()
    const added = await json(key, 'add_task', {
      title: 'Call the bank',
      deadline: '2026-10-06',
      priority: 3,
      labels: ['money'],
    })
    expect(added).toMatchObject({
      title: 'Call the bank',
      deadline: '2026-10-06',
      priority: 3,
      labels: ['money'],
      done: false,
    })
    const id = added.id as string
    await json(key, 'add_task', { title: 'Post the letter' })
    expect((await json(key, 'list_tasks', {})).todos).toMatchObject([
      { id, title: 'Call the bank' },
      { title: 'Post the letter' },
    ])
    expect((await json(key, 'list_tasks', { label: 'money' })).todos).toHaveLength(1)
    expect(await json(key, 'update_task', { id, done: true, priority: 1 })).toMatchObject({
      done: true,
      priority: 1,
    })
    expect((await json(key, 'list_tasks', {})).todos.map((one) => one.title)).toEqual(['Post the letter'])
    expect((await json(key, 'list_tasks', { done: true })).total).toBe(2)
    expect(await read(key, 'Inbox.md')).not.toContain('Call the bank')
    const rows = env.db.prepare('select id, fields from inbox_items').all() as {
      id: string
      fields: string
    }[]
    expect(rows.map((one) => one.id)).toContain(id)
  })
  test('a time is kept on its day, sorts within it, moves with a repeat and goes with its day', async () => {
    const key = await connector()
    await json(key, 'add_task', { title: 'All day', deadline: '2026-10-06', priority: 3 })
    const added = await json(key, 'add_task', {
      title: 'Call the bank',
      start: '2026-10-05',
      startTime: '09:30',
      deadline: '2026-10-06',
      deadlineTime: '13:00',
      repeat: 'every day',
    })
    expect(added).toMatchObject({ startTime: '09:30', deadlineTime: '13:00' })
    expect((await json(key, 'list_tasks')).todos.map((one) => one.title)).toEqual(['Call the bank', 'All day'])
    const id = added.id as string
    expect(await json(key, 'update_task', { id, done: true })).toMatchObject({
      startTime: '09:30',
      deadlineTime: '13:00',
    })
    expect(await json(key, 'update_task', { id, start: '' })).toMatchObject({ start: null, startTime: null })
    expect(await json(key, 'update_task', { id, deadlineTime: '' })).toMatchObject({ deadlineTime: null })
    expect(await tool(key, 'update_task', { id, startTime: '09:30' })).toContain('startTime needs a start.')
    expect(await tool(key, 'update_task', { id, deadlineTime: '9am' })).toContain('deadlineTime is a time as HH:MM.')
  })
  test('a change lands over what a device with a clock ahead wrote to the same field', async () => {
    const key = await connector()
    const id = (await json(key, 'add_task', { title: 'Call the bank' })).id as string
    const ahead = `${(Date.now() + 86_400_000).toString(36).padStart(9, '0')}-0000-phone`
    env.db.prepare('update inbox_items set stamps = json_set(stamps, ?, ?) where id = ?').run('$.done', ahead, id)
    expect(await json(key, 'update_task', { id, done: true })).toMatchObject({ done: true })
    expect((await json(key, 'list_tasks', { done: true })).todos[0]).toMatchObject({
      id,
      done: true,
    })
    const stamps = JSON.parse(
      (env.db.prepare('select stamps from inbox_items where id = ?').get(id) as { stamps: string }).stamps,
    ) as Record<string, string>
    expect((stamps.done ?? '') > ahead).toBe(true)
  })
  test('belong to no space: none is written, kept from before, read or filtered on', async () => {
    const key = await connector()
    const stored = (id: string) =>
      JSON.parse(
        (env.db.prepare('select fields from inbox_items where id = ?').get(id) as { fields: string }).fields,
      ) as Record<string, unknown>
    expect(await tool(key, 'add_task', { title: 'Call the bank', space: 'Work' })).toBe('add_task takes no space.')
    const added = await json(key, 'add_task', { title: 'Call the bank' })
    expect(added).not.toHaveProperty('space')
    expect(stored(added.id as string)).not.toHaveProperty('space')
    const old = (await json(key, 'add_task', { title: 'Post the letter' })).id as string
    env.db.prepare('update inbox_items set fields = json_set(fields, ?, ?) where id = ?').run('$.space', space, old)
    expect(await tool(key, 'update_task', { id: old, priority: 2, space: '' })).toBe('update_task takes no space.')
    const changed = await json(key, 'update_task', { id: old, priority: 2 })
    expect(changed).toMatchObject({ priority: 2 })
    expect(changed).not.toHaveProperty('space')
    expect(stored(old)).toMatchObject({ space, priority: 2 })
    expect(await tool(key, 'list_tasks', { space: 'Elsewhere' })).toBe('list_tasks takes no space.')
    const listed = await json(key, 'list_tasks')
    expect(listed.todos.map((one) => one.title)).toEqual(['Post the letter', 'Call the bank'])
    for (const one of listed.todos) expect(one).not.toHaveProperty('space')
  })
  describe('a repeating todo', () => {
    async function onTheDay<T>(work: () => Promise<T>): Promise<T> {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(Date.UTC(2026, 10, 19, 22, 30))
      try {
        return await work()
      } finally {
        vi.useRealTimers()
      }
    }
    const fields = (id: string) =>
      JSON.parse(
        (env.db.prepare('select fields from inbox_items where id = ?').get(id) as { fields: string }).fields,
      ) as Record<string, unknown>
    test('is added with its rule, and listed with it', async () => {
      const key = await connector()
      const added = await json(key, 'add_task', {
        title: 'Pay rent',
        deadline: '2026-11-01',
        repeat: 'every month on the 1st',
      })
      expect(added.repeat).toBeTruthy()
      expect(fields(added.id as string).repeat).toBe(added.repeat)
      expect((await json(key, 'list_tasks', {})).todos).toMatchObject([{ id: added.id, repeat: added.repeat }])
      const plain = await json(key, 'add_task', { title: 'Once' })
      expect(plain.repeat).toBeNull()
    })
    test('moves to its next dates when done, its steps undone, and keeps a done copy', async () => {
      const key = await connector()
      env.db.prepare("update users set zone = 'Asia/Tokyo'").run()
      const added = await json(key, 'add_task', {
        title: 'Pay rent',
        deadline: '2026-11-01',
        repeat: 'every month on the 1st',
        labels: ['home'],
      })
      const id = added.id as string
      const step = JSON.stringify({ id: 's1', title: 'Log in', done: true })
      env.db
        .prepare("update inbox_items set fields = json_set(fields, '$.subtasks', json_array(?)) where id = ?")
        .run(step, id)
      const moved = await onTheDay(() => json(key, 'update_task', { id, done: true, priority: 2 }))
      const subtasks = [{ id: 's1', title: 'Log in', done: false }]
      const now = { id, done: false, deadline: '2026-12-01', repeat: added.repeat, priority: 2, subtasks }
      expect(moved).toMatchObject(now)
      expect(fields(id).subtasks).toEqual([JSON.stringify({ id: 's1', title: 'Log in', done: false })])
      const all = await json(key, 'list_tasks', { done: true })
      expect(all.total).toBe(2)
      const [first, copy] = all.todos
      expect(first?.id).toBe(id)
      expect(fields(copy?.id ?? '').created).toBe(fields(copy?.id ?? '').doneAt)
      expect(copy).toMatchObject({
        title: 'Pay rent',
        done: true,
        deadline: '2026-11-01',
        repeat: null,
        labels: ['home'],
      })
      expect((await json(key, 'list_tasks', {})).todos).toMatchObject([{ id, deadline: '2026-12-01' }])
    })
    test('keeps one done copy of an occurrence, named by it, when a device ticked it too', async () => {
      const key = await connector()
      const added = await json(key, 'add_task', {
        title: 'Pay rent',
        deadline: '2026-11-01',
        repeat: 'every month on the 1st',
      })
      const id = added.id as string
      const copy = doneCopyId({ id, start: null, deadline: '2026-11-01' }, '2026-11-20')
      expect(copy).toBe(`${id}-2026-11-01`)
      const stamp = `${Date.UTC(2026, 10, 19, 12).toString(36).padStart(9, '0')}-0000-phone`
      const phone = {
        kind: 'todo',
        title: 'Pay rent',
        deadline: '2026-11-01',
        done: true,
        gone: false,
        repeat: null,
        created: 1,
      }
      env.db
        .prepare('insert into inbox_items (user_id, id, fields, stamps, seq, at, by) values (?, ?, ?, ?, 1, 1, ?)')
        .run(
          (env.db.prepare('select id from users').get() as { id: string }).id,
          copy,
          JSON.stringify(phone),
          JSON.stringify(Object.fromEntries(Object.keys(phone).map((one) => [one, stamp]))),
          'phone',
        )
      await onTheDay(() => json(key, 'update_task', { id, done: true }))
      const done = (await json(key, 'list_tasks', { done: true })).todos.filter((one) => one.id !== id)
      expect(done.map((one) => one.id)).toEqual([copy])
      expect(done[0]).toMatchObject({ done: true, deadline: '2026-11-01', repeat: null })
      const told = () => {
        const { stamps } = env.db.prepare('select stamps from inbox_items where id = ?').get(id) as { stamps: string }
        const of = JSON.parse(stamps) as Record<string, string>
        return new Set(['start', 'deadline', 'repeat', 'done'].map((one) => of[one])).size
      }
      expect(told()).toBe(1)
      await json(key, 'update_task', { id, start: null, deadline: '2026-11-01', repeat: 'every week', done: false })
      expect(told()).toBe(2)
      await json(key, 'update_task', { id: copy, description: 'By card', if_rev: done[0]?.rev })
      await onTheDay(() => json(key, 'update_task', { id, done: true }))
      expect(fields(copy)).toMatchObject({ title: 'Pay rent', description: 'By card', done: true })
      for (const title of ['Pay the new rent', 'Pay the last rent']) {
        const if_rev = (await json(key, 'list_tasks', {})).todos[0]?.rev
        await json(key, 'update_task', { id, title, deadline: '2026-11-01', if_rev })
        await onTheDay(() => json(key, 'update_task', { id, done: true }))
        expect(fields(copy)).toMatchObject({ title, description: 'By card' })
      }
    })
    test('counted from when it is done goes from the asker’s today', async () => {
      const key = await connector()
      env.db.prepare("update users set zone = 'Asia/Tokyo'").run()
      const added = await json(key, 'add_task', {
        title: 'Water plants',
        start: '2026-11-01',
        repeat: 'every! 10 days',
      })
      const moved = await onTheDay(() => json(key, 'update_task', { id: added.id, done: true }))
      expect(moved).toMatchObject({ done: false, start: '2026-11-30' })
    })
    test('a rule or a date sent along with the tick counts as given just before it', async () => {
      const key = await connector()
      const ticked = async (more: Record<string, unknown>) => {
        const { id } = await json(key, 'add_task', { title: 'Pay rent', deadline: '2026-11-15', repeat: 'every month' })
        const now = await onTheDay(() => json(key, 'update_task', { id, done: true, ...more }))
        const all = (await json(key, 'list_tasks', { done: true })).todos as { id: string; deadline?: unknown }[]
        const copies = all.filter((one) => one.id.startsWith(`${String(id)}-`)).map((one) => one.deadline)
        return [now.done, now.deadline, now.repeat, copies]
      }
      expect(await ticked({ repeat: null })).toEqual([true, '2026-11-15', null, []])
      expect(await ticked({ deadline: '2026-11-25' })).toEqual([false, '2026-12-25', 'every month', ['2026-11-25']])
    })
    test('a rule that does not read is refused, and an empty one stops it repeating', async () => {
      const key = await connector()
      const said = 'repeat is a rule like "every 3 days", or "every! 10 days" to count from when it is done.'
      expect(await tool(key, 'add_task', { title: 'Odd', repeat: 'whenever' })).toBe(said)
      const added = await json(key, 'add_task', { title: 'Pay rent', repeat: 'every week' })
      expect(await tool(key, 'update_task', { id: added.id, repeat: 'now and then' })).toBe(said)
      expect(await json(key, 'update_task', { id: added.id, repeat: '' })).toMatchObject({ repeat: null })
    })
  })
  test('a todo larger than a device reads is neither added nor made by a change', async () => {
    const key = await connector()
    const { id } = await json(key, 'add_task', { title: 'Call the bank' })
    for (const [name, args] of [
      ['update_task', { id }],
      ['add_task', { title: 'Big' }],
    ] as const) {
      expect(await tool(key, name, { ...args, description: '€'.repeat(8000) })).toMatch(/too large/)
    }
    expect((await json(key, 'list_tasks', {})).todos).toMatchObject([{ id, title: 'Call the bank' }])
    const page = await call<InboxPage>(env, '/v2/inbox', { token, method: 'GET' })
    expect(inboxPageOf(page.json)?.items.map((one) => one.id)).toEqual([id])
  })
  test('refused in sentences: a token that only reads, a todo that is gone, a bad day, no title', async () => {
    expect(await tool(await connector(true), 'add_task', { title: 'No' })).toMatch(/only read/)
    const key = await connector()
    expect(await tool(key, 'update_task', { id: 'nothing', done: true })).toBe('There is no todo nothing.')
    for (const deadline of ['tomorrow', '2026-02-30']) {
      expect(await tool(key, 'add_task', { title: 'Soon', deadline })).toBe('deadline is a day as YYYY-MM-DD.')
    }
    expect(await tool(key, 'add_task', { title: '  ' })).toBe('A todo needs a title.')
    expect(await tool(key, 'list_tasks', { limit: 0 })).toMatch(/whole number/)
  })
  test('a change that leaves labels or the title as null keeps them as they were', async () => {
    const key = await connector()
    const added = await json(key, 'add_task', {
      title: 'Call the bank',
      labels: ['work'],
    })
    const changed = await json(key, 'update_task', {
      id: added.id,
      done: true,
      labels: null,
      title: null,
    })
    expect(changed).toMatchObject({ title: 'Call the bank', labels: ['work'], done: true })
    expect(await tool(key, 'update_task', { id: added.id, labels: 'money' })).toBe(
      'update_task takes labels as a list of words.',
    )
    expect(await json(key, 'list_tasks', { done: true })).toMatchObject({ todos: [{ labels: ['work'] }] })
  })
  test('labels added and taken off by name change those labels only, on the labels the todo has when written', async () => {
    const key = await connector()
    const added = await json(key, 'add_task', { title: 'Pack', labels: ['home'] })
    await json(key, 'update_task', { id: added.id, labels: ['home', 'trip'] })
    expect(
      await json(key, 'update_task', { id: added.id, addLabels: ['  family '], removeLabels: [' home'] }),
    ).toMatchObject({ labels: ['trip', 'family'] })
    expect(
      await json(key, 'update_task', {
        id: added.id,
        labels: ['a', 'b'],
        addLabels: ['c', 'b'],
        removeLabels: ['b', 'a'],
      }),
    ).toMatchObject({ labels: ['c', 'b'] })
  })
  test('an alias is read as the argument it stands for, as on Orden, and a device reads the same todo', async () => {
    const key = await connector()
    const said = await json(key, 'add_task', { title: 'Post', labels: ['home'], deadline: today })
    const aliased = await json(key, 'add_task', { text: 'Post', tags: ['home'], due: today })
    expect(aliased).toEqual({ ...said, id: aliased.id, order: Number(said.order) + 1 })
    const page = await call<InboxPage>(env, '/v2/inbox', { token, method: 'GET' })
    const items = inboxPageOf(page.json)?.items ?? []
    const devices = items.map(({ fields: { order: _, created: __, ...fields } }) => fields)
    expect(devices).toHaveLength(2)
    expect(devices[1]).toEqual(devices[0])
    const both = { at: said.id, title: 'Post it', text: 'Send it', due: null, if_rev: said.rev }
    const changed = await json(key, 'update_task', both)
    expect(changed).toMatchObject({ id: said.id, title: 'Post it', deadline: null })
  })
  test('an argument a todo tool does not take is refused by its name, and nothing changes', async () => {
    const key = await connector()
    const added = await json(key, 'add_task', { title: 'Pack' })
    expect(await tool(key, 'update_task', { id: added.id, priority: 1, addLabel: 'x' })).toBe(
      'update_task takes no addLabel.',
    )
    expect(await json(key, 'list_tasks')).toMatchObject({ todos: [{ title: 'Pack', priority: 0 }] })
    expect(await tool(key, 'list_tasks', { lable: 'home', limt: 2 })).toBe('list_tasks takes no lable, limt.')
    await basesTurned(true)
    expect(await tool(key, 'query_base', { space: 'Work', path: 'Books.base', viewing: 'x' })).toBe(
      'query_base takes no viewing.',
    )
    expect((await json(key, 'list_tasks')).todos.map((one) => one.title)).toEqual(['Pack'])
  })
  test('an argument of the wrong kind is refused by its name, and nothing changes', async () => {
    const key = await connector()
    const added = await json(key, 'add_task', { title: 'Pack', labels: ['home'] })
    const refusals = [
      [{ addLabels: 'family' }, 'update_task takes addLabels as a list of words.'],
      [{ labels: 'family' }, 'update_task takes labels as a list of words.'],
      [{ done: 'true' }, 'update_task takes done as true or false.'],
      [{ addLabels: ['', 7, null] }, 'update_task takes addLabels as a list of words.'],
      [{ priority: '2' }, 'update_task takes priority as a whole number.'],
    ] as const
    for (const [args, said] of refusals) expect(await tool(key, 'update_task', { id: added.id, ...args })).toBe(said)
    expect(await tool(key, 'list_tasks', { limit: '5' })).toBe('list_tasks takes limit as a whole number.')
    expect(await json(key, 'list_tasks')).toMatchObject({ todos: [{ title: 'Pack', labels: ['home'], done: false }] })
  })
  test('a todo is refused past the limits a device keeps it to, in the words a device uses', async () => {
    const key = await connector()
    const many = Array.from({ length: 21 }, (_, at) => `l${at}`)
    expect(await tool(key, 'add_task', { title: 'Pack', labels: many })).toBe('a todo has at most 20 labels')
    expect(await tool(key, 'add_task', { title: 'Pack', labels: ['l'.repeat(51)] })).toBe(
      'a label is at most 50 characters',
    )
    expect(await tool(key, 'add_task', { title: 't'.repeat(501) })).toBe('a title is at most 500 characters')
    const added = await json(key, 'add_task', { title: 'Pack', labels: many.slice(0, 20) })
    expect(await tool(key, 'update_task', { id: added.id, addLabels: ['one more'] })).toBe(
      'a todo has at most 20 labels',
    )
    expect((await json(key, 'list_tasks')).todos.map((one) => one.title)).toEqual(['Pack'])
  })
  test('a todo already past a limit may be brought back under it a label at a time, but not given more', async () => {
    const key = await connector()
    const id = (await json(key, 'add_task', { title: 'Pack' })).id as string
    const many = Array.from({ length: 25 }, (_, at) => `l${at}`)
    env.db
      .prepare('update inbox_items set fields = json_set(fields, ?, json(?)) where id = ?')
      .run('$.labels', JSON.stringify(many), id)
    expect(await json(key, 'update_task', { id, removeLabels: ['l0'] })).toMatchObject({
      labels: many.slice(1),
    })
    expect(await json(key, 'update_task', { id, priority: 2 })).toMatchObject({ priority: 2 })
    expect(await tool(key, 'update_task', { id, addLabels: ['one more'] })).toBe('a todo has at most 20 labels')
    const spaced = `${'x'.repeat(30)}  ${'y'.repeat(30)}`
    env.db
      .prepare('update inbox_items set fields = json_set(fields, ?, json(?)) where id = ?')
      .run('$.labels', JSON.stringify([spaced]), id)
    expect(await json(key, 'update_task', { id, addLabels: ['short'] })).toMatchObject({
      labels: [`${'x'.repeat(30)} ${'y'.repeat(30)}`, 'short'],
    })
  })
  test('null leaves a field as it was, but clears a day, a time and a repeat, as on Orden', async () => {
    const key = await connector()
    const full = {
      title: 'Pack',
      description: 'bags',
      labels: ['home'],
      start: '2099-11-10',
      startTime: '09:00',
      deadline: '2099-11-15',
      deadlineTime: '10:00',
      priority: 2,
      repeat: 'every month',
    }
    const { id, rev: if_rev } = (await json(key, 'add_task', full)) as unknown as { id: string; rev: string }
    const kept = { title: 'Pack', description: 'bags', labels: ['home'], priority: 2, done: false }
    const left = { title: null, description: null, labels: null, addLabels: null, removeLabels: null, done: null }
    expect(await json(key, 'update_task', { id, ...left })).toMatchObject({ ...kept, start: '2099-11-10' })
    expect(await json(key, 'update_task', { id, title: null, text: 'Pack the bags', if_rev })).toMatchObject({
      title: 'Pack the bags',
    })
    expect(await json(key, 'update_task', { id, priority: null })).toMatchObject({ priority: 2 })
    expect(await json(key, 'update_task', { id, done: true, occurrence: null })).toMatchObject({
      deadline: '2099-12-15',
      done: false,
    })
    const cleared = { start: null, startTime: null, deadline: null, deadlineTime: null, repeat: null }
    expect(await json(key, 'update_task', { id, ...cleared })).toMatchObject(cleared)
    const listed = await json(key, 'list_tasks', { label: null, done: null, limit: null })
    expect(listed.todos.map((one) => one.title)).toEqual(['Pack the bags'])
    const dateless = (await json(key, 'add_task', { title: 'Water', repeat: 'every week' })).id as string
    expect(await json(key, 'update_task', { id: dateless, done: true, occurrence: null })).toMatchObject({
      id: dateless,
    })
  })
  test('a tick sent again with the date it was read on does not tick the next date', async () => {
    const key = await connector()
    const added = await json(key, 'add_task', { title: 'Pay rent', deadline: '2026-11-15', repeat: 'every month' })
    const tick = { id: added.id, done: true, occurrence: '2026-11-15' }
    expect(await json(key, 'update_task', tick)).toMatchObject({ deadline: '2026-12-15', done: false })
    expect(await tool(key, 'update_task', tick)).toBe(
      'the todo is on 2026-12-15 now, not on the date this tick was for; do not tick it again with the old date.',
    )
    const rent = (await json(key, 'list_tasks', { done: true })).todos.filter((one) => one.title === 'Pay rent')
    expect(rent.map((one) => (one as { deadline?: string }).deadline).sort()).toEqual(['2026-11-15', '2026-12-15'])
    expect(await tool(key, 'update_task', { ...tick, occurrence: 'next week' })).toBe(
      'occurrence is a day as YYYY-MM-DD.',
    )
  })
  test('are listed with the tools, and the base tools only once databases are turned on', async () => {
    const key = await connector()
    const names = async () => {
      const response = await rpc(env, key, 'tools/list', {})
      return response.json.result.tools.map((one) => one.name)
    }
    const before = await names()
    expect(before).toEqual(expect.arrayContaining(['list_tasks', 'add_task', 'update_task']))
    expect(before).not.toContain('query_base')
    await basesTurned(true)
    expect(await names()).toEqual(expect.arrayContaining(['query_base', 'add_row']))
  })
})
const BOOKS = ['filters: file.inFolder("Books")', 'views:', '  - type: table', '    name: All', ''].join('\n')
describe('bases, with Orden closed', () => {
  test('refused while databases are off, and the base left as it was', async () => {
    await baseFile('Books.base', BOOKS)
    const key = await connector()
    const off = async (name: string, args: Record<string, unknown>) => {
      const response = await rpc(env, key, 'tools/call', { name, arguments: args })
      expect(response.json.result.isError).toBe(true)
      expect(response.json.result.content[0]?.text).toContain('Databases are turned off')
    }
    await off('query_base', { space: 'Work', path: 'Books.base' })
    await off('add_row', { space: 'Work', base: 'Books.base', title: 'Emma' })
    expect(await read(key, 'Books/Emma.md')).not.toContain('status')
    await basesTurned(true)
    expect(await json(key, 'query_base', { space: 'Work', path: 'Books.base' })).toMatchObject({
      total: 1,
    })
    await basesTurned(false)
    await off('query_base', { space: 'Work', path: 'Books.base' })
  })
  test('a view queried, and a row added in the folder it looks in', async () => {
    await baseFile('Books.base', BOOKS)
    await basesTurned(true)
    const key = await connector()
    expect(await json(key, 'query_base', { space: 'Work', path: 'Books.base' })).toMatchObject({
      total: 1,
      groups: [{ rows: [{ path: 'Books/Dune.md', status: 'reading' }] }],
    })
    expect(
      await json(key, 'add_row', {
        space: 'Work',
        base: 'Books.base',
        title: 'Emma',
        properties: { status: 'next' },
      }),
    ).toMatchObject({ path: 'Books/Emma.md', created: true })
    expect(await read(key, 'Books/Emma.md')).toBe('---\nstatus: next\n---\n')
  })
  test('a row added from a template is filled on the asker’s clock, the view’s template first', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.UTC(2026, 9, 7, 20))
    try {
      env.db.prepare("update users set zone = 'Asia/Tokyo'").run()
      for (const [path, content] of [
        ['Templates/Book.md', '---\nstatus: new\nrepeat: every day\n---\n# {{title}}\n\nAdded {{date}} at {{time}}\n'],
        ['Templates/Shelf.md', '# {{title}} on the shelf\n'],
      ]) {
        await call(env, `/v1/spaces/${space}/notes`, { token, body: { path, content } })
      }
      await baseFile(
        'Books.base',
        [
          'filters: file.inFolder("Books")',
          'orden:',
          '  template: "[[Templates/Book]]"',
          'views:',
          '  - type: table',
          '    name: All',
          '  - type: cards',
          '    name: Shelf',
          '    orden:',
          '      template: "[[Templates/Shelf|shelf]]"',
          '',
        ].join('\n'),
      )
      await basesTurned(true)
      const key = await connector()
      await tool(key, 'add_row', { space: 'Work', base: 'Books.base', title: 'Emma' })
      expect(await read(key, 'Books/Emma.md')).toBe('---\nstatus: new\n---\nAdded 2026-10-08 at 05:00\n')
      await tool(key, 'add_row', {
        space: 'Work',
        base: 'Books.base',
        view: 'Shelf',
        title: 'Emma',
      })
      expect(await read(key, 'Books/Emma 2.md')).toBe('# Emma 2 on the shelf\n')
    } finally {
      vi.useRealTimers()
    }
  })
  test('a row added from a template named by its name alone, as the app finds it', async () => {
    await call(env, `/v1/spaces/${space}/notes`, {
      token,
      body: { path: 'Templates/Book.md', content: '# {{title}}\n\nA book.\n' },
    })
    await baseFile('Books.base', ['filters: file.inFolder("Books")', 'orden:', '  template: "[[book]]"', ''].join('\n'))
    await basesTurned(true)
    const key = await connector()
    await tool(key, 'add_row', { space: 'Work', base: 'Books.base', title: 'Emma' })
    expect(await read(key, 'Books/Emma.md')).toBe('A book.\n')
  })
  test('a row whose template is gone is refused, and no note is made', async () => {
    await baseFile('Books.base', ['filters: file.inFolder("Books")', 'orden:', '  template: "[[Gone]]"', ''].join('\n'))
    await basesTurned(true)
    const key = await connector()
    expect(await tool(key, 'add_row', { space: 'Work', base: 'Books.base', title: 'Emma' })).toContain('no note at')
    expect(await tool(key, 'list_notes', { space: 'Work' })).not.toContain('Emma')
  })
  test('a template named by its name passes over a protected namesake, in any case of its letters', async () => {
    for (const [path, content] of [
      ['Diary/Ärzte.md', 'the secret words\n'],
      ['Templates/Ärzte.md', '# {{title}} visit\n'],
    ]) {
      await call(env, `/v1/spaces/${space}/notes`, { token, body: { path, content } })
    }
    await call(env, `/v1/protected/spaces/${space}`, {
      method: 'PUT',
      token,
      body: { protected: { Diary: 'password' } },
    })
    await baseFile(
      'Visits.base',
      ['filters: file.inFolder("Visits")', 'orden:', '  template: "[[ärzte]]"', ''].join('\n'),
    )
    await basesTurned(true)
    const key = await connector()
    await tool(key, 'add_row', { space: 'Work', base: 'Visits.base', title: 'Anna' })
    expect(await read(key, 'Visits/Anna.md')).toBe('# Anna visit\n')
  })
  test('a row title or a note path is never a hidden note', async () => {
    await baseFile('Books.base', BOOKS)
    await basesTurned(true)
    const key = await connector()
    expect(await tool(key, 'add_row', { space: 'Work', base: 'Books.base', title: '.Secret' })).toMatch(/is hidden/)
    expect(await tool(key, 'write_note', { space: 'Work', path: '.hidden/x.md', content: 'hi' })).not.toMatch(/^Saved/)
    expect(await tool(key, 'write_note', { space: 'Work', path: 'a/.b.md', content: 'hi' })).not.toMatch(/^Saved/)
    expect(await tool(key, 'list_notes', { space: 'Work' })).not.toMatch(/\.Secret|\.hidden|\.b\.md/)
  })
  test('a base filtered by tag finds the notes tagged in their front matter', async () => {
    for (const [path, content] of [
      ['Inline.md', 'Body #book\n'],
      ['Front.md', '---\ntags: [book]\n---\nBody\n'],
    ]) {
      await call(env, `/v1/spaces/${space}/notes`, { token, body: { path, content } })
    }
    await baseFile(
      'Books.base',
      ['filters: file.hasTag("book")', 'views:', '  - type: table', '    name: All', ''].join('\n'),
    )
    await basesTurned(true)
    const key = await connector()
    await tool(key, 'add_row', { space: 'Work', base: 'Books.base', title: 'Emma' })
    const answer = await json(key, 'query_base', { space: 'Work', path: 'Books.base' })
    expect(answer).toMatchObject({ total: 3 })
  })
  test('a base reads a note’s links, its time and its cover as the app does', async () => {
    for (const [path, content] of [
      ['People/Ada.md', '---\nborn: 1815\n---\n'],
      ['Day1.md', '---\nwho: "[[Ada]]"\n---\nSee [[Ada]]\n'],
    ]) {
      await call(env, `/v1/spaces/${space}/notes`, { token, body: { path, content } })
    }
    env.db.prepare(`update notes set meta = ? where path = 'People/Ada.md'`).run('{"cover":"ada.png"}')
    await basesTurned(true)
    const key = await connector(true)
    const answer = await json(key, 'query_base', {
      space: 'Work',
      yaml: [
        'filters: file.mtime > now() - "7 days"',
        'formulas:',
        '  back: file.backlinks.length',
        '  born: who.asFile().properties.born',
        'views:',
        '  - type: table',
        '    name: All',
        '    order: [file.name, cover, formula.back, formula.born]',
        '',
      ].join('\n'),
    })
    const rows = (answer.groups as { rows: Record<string, unknown>[] }[])[0]?.rows
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'Day1.md', 'formula.back': 0, 'formula.born': 1815 }),
        expect.objectContaining({ path: 'People/Ada.md', cover: 'ada.png', 'formula.back': 1 }),
      ]),
    )
  })
  test('a base said as yaml', async () => {
    const yaml = BOOKS.replace('file.inFolder("Books")', 'status == "reading"')
    await basesTurned(true)
    expect(await json(await connector(true), 'query_base', { space: 'Work', yaml })).toMatchObject({
      total: 1,
    })
  })
  test('a date written with its offset is read on the clock of the person asking', async () => {
    env.db.prepare("update users set zone = 'Asia/Tokyo'").run()
    await call(env, `/v1/spaces/${space}/notes`, {
      token,
      body: { path: 'Trip.md', content: '---\nleaves: 2026-03-11T02:00:00+09:00\n---\n' },
    })
    await basesTurned(true)
    const answer = await json(await connector(true), 'query_base', {
      space: 'Work',
      yaml: 'filters: \'leaves.date() == date("2026-03-11") && leaves.hour == 2\'\n',
    })
    expect(answer).toMatchObject({ total: 1, groups: [{ rows: [{ path: 'Trip.md' }] }] })
  })
})
describe('words a person wrote in a todo', () => {
  const rows = () => env.db.prepare('select id, fields from inbox_items order by id').all() as { fields: string }[]
  const personWrites = (description: string) =>
    env.db
      .prepare("update inbox_items set fields = json_set(fields, '$.description', ?), seq = seq + 100")
      .run(description)
  const refused = (id: unknown) =>
    `todo ${String(id)} holds words this call has not read: list_tasks, then send its rev as if_rev`
  test('are replaced only by a call that names the rev they were given with, whatever else it changes', async () => {
    const key = await connector()
    const { id, rev } = await json(key, 'add_task', { title: 'Rent', deadline: today, repeat: 'every month' })
    personWrites('Ask first')
    const was = rows()
    for (const words of [{ title: 'Pay' }, { description: '' }, { title: 'Pay', description: 'Paid' }]) {
      for (const more of [{}, { priority: 2 }, { done: true }]) {
        for (const if_rev of [undefined, '', rev]) {
          expect(await tool(key, 'update_task', { id, ...words, ...more, if_rev })).toBe(refused(id))
        }
      }
    }
    expect(rows()).toEqual(was)
    const ranked = await json(key, 'update_task', { id, priority: 2 })
    expect(ranked).toMatchObject({ description: 'Ask first', rev: (await json(key, 'list_tasks')).todos[0]?.rev })
    const ticked = { id, title: 'Pay', done: true, occurrence: today, if_rev: ranked.rev }
    expect(await json(key, 'update_task', ticked)).toMatchObject({ title: 'Pay', deadline: '2027-01-12', done: false })
    expect(rows().map((one) => JSON.parse(one.fields) as unknown)).toMatchObject(
      Array(2).fill({ title: 'Pay', description: 'Ask first' }),
    )
  })
  test('are kept when they arrive between the look and the write', async () => {
    const key = await connector()
    const { id, rev } = await json(key, 'add_task', { title: 'Rent' })
    const batch = env.DB.batch.bind(env.DB)
    vi.spyOn(env.DB, 'batch').mockImplementationOnce((all) => {
      personWrites('Ask first')
      return batch(all)
    })
    expect(await tool(key, 'update_task', { id, description: 'Paid', if_rev: rev })).toBe(refused(id))
    expect(await json(key, 'list_tasks')).toMatchObject({ todos: [{ description: 'Ask first' }] })
  })
  test('a change that loses every race to them is said to be not kept, to an agent and to a device', async () => {
    const key = await connector()
    const { id } = await json(key, 'add_task', { title: 'Rent' })
    const batch = env.DB.batch.bind(env.DB)
    const racing = vi.spyOn(env.DB, 'batch').mockImplementation((all) => {
      personWrites('Ask first')
      return batch(all)
    })
    expect(await tool(key, 'update_task', { id, priority: 2 })).toBe(
      `Other changes to todo ${String(id)} kept arriving first, so this one was not kept: try again.`,
    )
    const stamps = { repeat: inboxStamp(Date.parse(`${today}T12:01:00.000Z`), 0, 'phone') }
    const changes = [{ id, fields: { repeat: 'every week' }, stamps }]
    expect((await call(env, '/v2/inbox', { token, body: { changes } })).status).toBe(503)
    racing.mockRestore()
    expect((await call(env, '/v2/inbox', { token, body: { changes } })).status).toBe(200)
    expect((await json(key, 'list_tasks')).todos).toMatchObject([{ priority: 0, repeat: 'every week' }])
  })
})
describe('changes within one millisecond', () => {
  test('an update in the same millisecond as the add still lands', async () => {
    const key = await connector(false)
    vi.spyOn(Date, 'now').mockReturnValue(Date.now())
    try {
      const made = await json(key, 'add_task', { title: 'Plan' })
      const more = await json(key, 'update_task', { id: made.id, title: 'Plan more', if_rev: made.rev })
      await tool(key, 'update_task', { id: made.id, description: 'And then some', if_rev: more.rev })
      expect((await json(key, 'list_tasks', {})).todos).toMatchObject([
        { id: made.id, title: 'Plan more', description: 'And then some' },
      ])
    } finally {
      vi.restoreAllMocks()
    }
  })
})
describe('a base over more notes than are read', () => {
  test('says it is partial', async () => {
    env.db.exec(`with recursive n(at) as (select 1 union all select at + 1 from n where at < 2005)
      insert into notes (id, space_id, path, seq, version, updated_at, deleted, size, hash, kind)
      select 'r' || at, '${space}', 'rows/r' || at || '.md', 1000 + at, 1, 1, 0, 0, '', 'note' from n`)
    await basesTurned(true)
    const answer = await json(await connector(true), 'query_base', {
      space: 'Work',
      yaml: 'filters: \'kind == "row"\'\n',
    })
    expect(answer.partial).toBe(true)
  })
})
