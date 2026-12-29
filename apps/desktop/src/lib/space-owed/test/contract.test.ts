import { beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  who: null as string | null,
  answer: 0,
  asked: [] as string[],
  ended: [] as string[],
  kept: undefined as { icon: string | null; tint?: string | null } | undefined,
}))
vi.mock('../../accounts/src/api', async (importOriginal) => {
  const { ApiError } = await importOriginal<{
    ApiError: new (status: number, message: string, body: unknown) => Error
  }>()
  const ask = (what: string) => () => {
    world.asked.push(what)
    if (world.answer === 0) return Promise.reject(new Error('offline'))
    if (world.answer !== 200) return Promise.reject(new ApiError(world.answer, 'no', { error: 'no' }))
    return Promise.resolve(what === 'icon' && world.kept ? { space: world.kept } : undefined)
  }
  return {
    account: {
      get who() {
        return world.who
      },
      spaceEnded: (id: string) => world.ended.push(id),
    },
    api: {
      leaveSpace: ask('leave'),
      deleteSpace: ask('delete'),
      setSpaceIcon: ask('icon'),
      renameSpace: ask('name'),
      reorderSpaces: ask('order'),
    },
  }
})
const owed = await import('../src/api')
const ended = (who: string) => Object.keys(owed.owed(who, 'end'))
beforeEach(() => {
  localStorage.clear()
  world.who = null
  world.answer = 0
  world.asked = []
  world.ended = []
  world.kept = undefined
})
describe('who owes the server', () => {
  test('is whoever the account module says is here, else nobody', () => {
    expect(owed.holder()).toBeNull()
    world.who = 'guest:g1'
    expect(owed.holder()).toBe('guest:g1')
  })
  test('owes for each kind of change until it is sent, and for a refused icon no more', async () => {
    const icon = { icon: 'star', tint: null }
    const sends = [
      () => owed.send('t', 'u1', 'name', 's1', 'Plans'),
      () => owed.send('t', 'u1', 'order', 'order', ['s1']),
      () => owed.send('t', 'u1', 'end', 's1', 'leave'),
      () => owed.send('t', 'u1', 'icon', 's1', icon),
    ]
    for (const send of sends) {
      world.who = 'u1'
      world.answer = 0
      await send()
      expect(owed.spacesOwe()).toBe(true)
      world.who = 'u2'
      expect(owed.spacesOwe()).toBe(false)
      world.who = 'u1'
      world.answer = 200
      await send()
      expect(owed.spacesOwe()).toBe(false)
    }
    world.answer = 400
    await owed.send('t', 'u1', 'icon', 's1', icon)
    expect(owed.owed('u1', 'icon').s1).toEqual(icon)
    expect(owed.spacesOwe()).toBe(false)
  })
})
describe('what the server did not hear', () => {
  test('a space ended offline stays owed until the server takes it', async () => {
    await owed.send('t', 'u1', 'end', 's1', 'delete')
    expect(ended('u1')).toEqual(['s1'])
    expect(ended('u2')).toEqual([])
    expect(world.ended).toEqual([])
    world.answer = 200
    world.who = 'u1'
    await owed.settle('t', 'u1', 'end')
    expect(world.ended).toEqual(['s1'])
    expect(world.asked).toEqual(['delete', 'delete'])
    expect(ended('u1')).toEqual([])
  })
  test('a refusal settles it, a server that is struggling does not', async () => {
    world.answer = 503
    await owed.send('t', 'u1', 'end', 's1', 'leave')
    expect(ended('u1')).toEqual(['s1'])
    world.answer = 403
    await owed.settle('t', 'u1', 'end')
    expect(ended('u1')).toEqual([])
  })
  test('an icon is owed until sent', async () => {
    await owed.send('t', 'u1', 'icon', 's1', { icon: 'star', tint: null })
    expect(owed.owed('u1', 'icon').s1).toEqual({ icon: 'star', tint: null })
    world.answer = 200
    await owed.send('t', 'u1', 'icon', 's1', { icon: 'star', tint: null })
    expect(owed.owed('u1', 'icon').s1).toBeUndefined()
  })
  test('a chosen icon the server will not keep stays owed, so the server never takes it back (#2329)', async () => {
    const picture = { icon: 'data:image/png;base64,iVBORw0KGgo=', tint: null }
    world.answer = 400
    await owed.send('t', 'u1', 'icon', 's1', picture)
    expect(owed.owed('u1', 'icon').s1).toEqual(picture)
    world.answer = 200
    world.kept = { icon: 'star', tint: null }
    await owed.send('t', 'u1', 'icon', 's1', picture)
    expect(owed.owed('u1', 'icon').s1).toEqual(picture)
    world.kept = { icon: picture.icon, tint: 'violet' }
    await owed.send('t', 'u1', 'icon', 's1', picture)
    expect(owed.owed('u1', 'icon').s1).toEqual(picture)
    world.kept = { icon: picture.icon, tint: null }
    await owed.send('t', 'u1', 'icon', 's1', picture)
    expect(owed.owed('u1', 'icon').s1).toBeUndefined()
  })
  test('an icon the server refused is not sent again by each pass, only a new choice or a new start sends one (#1733)', async () => {
    const refused = { icon: 'mask:data:image/png;base64,iVBORw0KGgo=', tint: null }
    world.answer = 400
    await owed.send('t', 'u1', 'icon', 's9', refused)
    world.asked = []
    for (let pass = 0; pass < 5; pass++) expect(await owed.settle('t', 'u1', 'icon', 's9')).toEqual(new Set(['s9']))
    expect(world.asked).toEqual([])
    expect(owed.owed('u1', 'icon').s9).toEqual(refused)
    vi.resetModules()
    const next = await import('../src/api')
    world.answer = 200
    expect(await next.settle('t', 'u1', 'icon', 's9')).toEqual(new Set(['s9']))
    expect(world.asked).toEqual(['icon'])
    expect(await next.settle('t', 'u1', 'icon', 's9')).toEqual(new Set([]))
  })
  test('one that never reached the server goes with every pass until it does', async () => {
    for (const answer of [0, 401, 503]) {
      world.answer = answer
      await owed.send('t', 'u1', 'icon', 's8', { icon: 'star', tint: null })
      world.asked = []
      expect(await owed.settle('t', 'u1', 'icon', 's8')).toEqual(new Set(['s8']))
      expect(world.asked, String(answer)).toEqual(['icon'])
    }
    world.answer = 200
    await owed.settle('t', 'u1', 'icon', 's8')
    expect(owed.owed('u1', 'icon').s8).toBeUndefined()
  })
  test('and one it kept is paid, its colour kept with it', async () => {
    world.answer = 200
    world.kept = { icon: 'star', tint: 'violet' }
    await owed.send('t', 'u1', 'icon', 's1', { icon: 'star', tint: 'violet' })
    expect(owed.owed('u1', 'icon').s1).toBeUndefined()
    world.kept = { icon: null, tint: null }
    await owed.send('t', 'u1', 'icon', 's1', { icon: null, tint: null })
    expect(owed.owed('u1', 'icon').s1).toBeUndefined()
  })
  test('names and the order of spaces are sent again once heard', async () => {
    await owed.send('t', 'u1', 'name', 's1', 'Work')
    await owed.send('t', 'u1', 'order', 'order', ['s2', 's1'])
    world.answer = 200
    await owed.settle('t', 'u1', 'name')
    expect(await owed.settle('t', 'u1', 'order')).toEqual(new Set(['order']))
    expect(await owed.settle('t', 'u1', 'order')).toEqual(new Set([]))
    expect(world.asked).toEqual(['name', 'order', 'name', 'order'])
  })
})
describe('two windows', () => {
  test('that owe at the same moment both keep what they owe, and a change made while an older one is sent stays', async () => {
    const other = await (vi.resetModules(), import('../src/api'))
    const setItem = localStorage.setItem.bind(localStorage)
    let first = true
    vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
      if (first) {
        first = false
        other.owe('u1', 'name', 's2', 'Home')
      }
      setItem(key, value)
    })
    owed.owe('u1', 'name', 's1', 'Work')
    expect(owed.owed('u1', 'name')).toEqual({ s1: 'Work', s2: 'Home' })
    owed.owe('u1', 'name', 's1', 'Job')
    owed.paid('u1', 'name', 's1', 'Work')
    expect(owed.owed('u1', 'name')).toEqual({ s1: 'Job', s2: 'Home' })
  })
})
test('what v0.23.4 still owed is taken over once, for each account and kind, and stays where storage takes no more', async () => {
  const former = {
    'orden:chat-ends': { u1: { c1: true } },
    'orden:space-ends': { u1: { s1: 'delete' }, 'guest:g1': { s2: 'leave', s3: 'other' } },
    'orden:space-icons-owed': { u1: { s4: { icon: 'star', tint: null } } },
    'orden:space-names-owed': { u1: { s5: 'Work' } },
    'orden:space-order-owed': { u1: { order: ['s5', 's4'] } },
  }
  for (const [key, value] of Object.entries(former)) localStorage.setItem(key, JSON.stringify(value))
  const full = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new Error('full')
  })
  vi.resetModules()
  await import('../src/api')
  for (const [key, value] of Object.entries(former)) expect(localStorage.getItem(key)).toBe(JSON.stringify(value))
  full.mockRestore()
  vi.resetModules()
  const next = await import('../src/api')
  for (const key of Object.keys(former)) expect(localStorage.getItem(key)).toBeNull()
  expect(next.owed('u1', 'chat')).toEqual({ c1: true })
  expect(next.owed('u1', 'end')).toEqual({ s1: 'delete' })
  expect(next.owed('guest:g1', 'end')).toEqual({ s2: 'leave' })
  expect(next.owed('u1', 'icon')).toEqual({ s4: { icon: 'star', tint: null } })
  expect(next.owed('u1', 'name')).toEqual({ s5: 'Work' })
  world.answer = 200
  expect((await next.settle('t', 'u1', 'order')).size).toBe(1)
  expect(world.asked).toEqual(['order'])
})
