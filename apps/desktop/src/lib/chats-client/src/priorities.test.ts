// @vitest-environment jsdom
import { beforeEach, describe, expect, test } from 'vitest'
import { type Heard, Priorities } from './priorities.svelte'

const said = (words: string, at: number, mine = false): Heard => ({
  from: mine ? 'Me' : 'Lucile',
  words,
  mine,
  at,
})
beforeEach(() => localStorage.clear())
describe('chat priorities', () => {
  test('off by default, and nothing is asked while off', async () => {
    const priorities = new Priorities()
    let asked = 0
    priorities.useAsker(() => () => {
      asked++
      return Promise.resolve('urgent')
    })
    expect(priorities.on).toBe(false)
    expect(await priorities.heard('k', 'Lunch', [said('fire!', 1)])).toBeNull()
    expect(asked).toBe(0)
  })
  test("a new message by somebody else is given the AI's level, once per message", async () => {
    const priorities = new Priorities()
    const asks: string[] = []
    priorities.useAsker(() => (messages) => {
      asks.push(messages.map((one) => one.content).join('\n'))
      return Promise.resolve('Important.')
    })
    priorities.setOn(true)
    const key = 'c'
    expect(await priorities.heard(key, 'Lunch', [said('at noon?', 5)])).toBe('important')
    expect(await priorities.heard(key, 'Lunch', [said('at noon?', 5)])).toBe('important')
    expect(asks).toHaveLength(1)
    expect(await priorities.heard(key, 'Lunch', [said('ok', 6, true)])).toBeNull()
    expect(new Priorities().levelOf(key)).toBe('important')
  })
  test("the reader's level is kept and taught to the next ask", async () => {
    const priorities = new Priorities()
    let last = ''
    priorities.useAsker(() => (messages) => {
      last = messages[0]?.content ?? ''
      return Promise.resolve('unimportant')
    })
    priorities.setOn(true)
    const key = 'c'
    priorities.reassign(key, 'urgent', { title: 'Server down', from: 'Ops', words: 'prod is down' })
    expect(priorities.levelOf(key)).toBe('urgent')
    await priorities.heard('d', 'Other', [said('hi', 9)])
    expect(last).toContain('"Server down" from Ops: "prod is down" -> urgent')
    expect(new Priorities().lessons).toHaveLength(1)
    priorities.useAsker(() => () => {
      priorities.reassign('d', 'important', { title: 'Other', from: '', words: '' })
      return Promise.resolve('unimportant')
    })
    expect(await priorities.heard('d', 'Other', [said('hi again', 10)])).toBe('important')
  })
  test("an Orden chat's level kept before is read back under the chat, and other services' go", () => {
    localStorage.setItem(
      'orden:chat-priorities',
      JSON.stringify({
        on: true,
        drafting: true,
        assigned: {
          'orden\norden\nc': { level: 'urgent', by: 'ai', at: 1 },
          'mail\na@x.org\nd': { level: 'important', by: 'ai', at: 2 },
        },
      }),
    )
    const priorities = new Priorities()
    expect(priorities.assigned).toEqual({ c: { level: 'urgent', by: 'ai', at: 1 } })
    expect(priorities.levelOf('c')).toBe('urgent')
    expect(priorities.on).toBe(true)
  })
  test('what is kept is the switch, the levels and the lessons in the one record v0.23.4 reads and writes (lxorb/orden-issues#2594)', () => {
    const kept = () => JSON.parse(localStorage.getItem('orden:chat-priorities') ?? 'null') as object
    const priorities = new Priorities()
    priorities.setOn(true)
    priorities.reassign('c', 'urgent', { title: 'Server down', from: 'Ops', words: 'prod is down' })
    const lessons = [{ title: 'Server down', from: 'Ops', words: 'prod is down', level: 'urgent' }]
    const assigned = { c: { level: 'urgent', by: 'reader', at: expect.any(Number) as number } }
    expect(kept()).toEqual({ on: true, assigned, lessons })
    localStorage.setItem('orden:chat-priorities', JSON.stringify({ ...kept(), on: false }))
    const again = new Priorities()
    expect([again.on, again.levelOf('c'), again.lessons]).toEqual([false, 'urgent', lessons])
    again.setOn(true)
    expect(kept()).toMatchObject({ on: true, lessons })
  })
  test('the switch that builds of unstable kept apart is taken over once (lxorb/orden-issues#2594)', () => {
    localStorage.setItem('orden:chat-priorities-on', 'true')
    expect(new Priorities().on).toBe(true)
    new Priorities().setOn(false)
    expect(new Priorities().on).toBe(false)
  })
})
