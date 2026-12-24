import { beforeEach, describe, expect, test, vi } from 'vitest'

const made = vi.hoisted(() => ({
  rooms: 0,
  left: 0,
  meets: [] as (() => Promise<unknown>)[],
  reads: (_on: boolean): void => undefined,
}))
const session = vi.hoisted(() => ({ stood: true, recheck: () => Promise.resolve(), name: null, user: null }))
const signIn = { stands: () => session.stood }
vi.mock('../../accounts/src/api', () => ({ account: { ...session, signIn } }))
vi.mock('../../collab-rooms/src/api', () => {
  class Room {
    readonly awareness = {}
    constructor({ carrying, reads }: { carrying: { met(): Promise<unknown> }; reads: (on: boolean) => void }) {
      made.rooms += 1
      made.reads = reads
      made.meets.push(() => carrying.met())
    }
    leave() {
      made.left += 1
    }
    shown() {
      return undefined
    }
    hand() {
      return undefined
    }
  }
  return { CarriedRoom: Room, CarriedPlaneRoom: Room }
})
const { rooms } = await import('./api')

function carried(noteId: string) {
  return {
    noteId,
    on: { relay: true } as const,
    carrying: {} as never,
    gone: () => undefined,
    holds: () => true,
  }
}
const open = () => made.rooms - made.left
beforeEach(() => {
  rooms.clear()
  made.rooms = 0
  made.left = 0
  made.meets.length = 0
})
test('a board is locked by the word of its room, as a note is', async () => {
  const note = { reads: false } as never as { reads: boolean; live: never }
  await rooms.carry('tab', { ...carried('heron'), on: { note, surface: {} as never } })
  made.reads(true)
  expect(note.reads).toBe(true)
})
describe('a note opened and closed again and again', () => {
  test('keeps no room open once it is closed, however soon it closes', async () => {
    for (let at = 0; at < 50; at++) {
      const coming = rooms.carry('tab', carried('heron'))
      rooms.letGo('tab')
      expect(await coming).toBeNull()
      const entered = rooms.carry('tab', carried('heron'))
      await entered
      expect(open()).toBe(1)
      rooms.letGo('tab')
    }
    expect(open()).toBe(0)
    expect(rooms.has('tab')).toBe(false)
  })
  test('asked twice before its room comes, opens it once', async () => {
    const both = await Promise.all([rooms.carry('tab', carried('heron')), rooms.carry('tab', carried('heron'))])
    expect(both.filter(Boolean)).toHaveLength(1)
    expect(made.rooms).toBe(1)
    rooms.letGo('tab')
  })
  test.each(['its own room', 'no other room'])('held while it meets its room, closes %s', async (which) => {
    const answers: ((met: 'hold') => void)[] = []
    const met = () => new Promise<'hold'>((resolve) => answers.push(resolve))
    const first = { ...carried('heron'), carrying: { met } as never }
    await rooms.carry('tab', first)
    const meeting = made.meets[0]?.()
    const again = which === 'no other room'
    if (again) {
      rooms.letGo('tab')
      await rooms.carry('tab', carried('heron'))
    }
    answers[0]?.('hold')
    expect(await meeting).toBe('hold')
    expect(open()).toBe(again ? 1 : 0)
    expect(rooms.has('tab')).toBe(again)
  })
  test('whose room did not open says so, and its next try opens it', async () => {
    const coming = rooms.carry('tab', carried('heron'))
    session.stood = false
    await expect(coming).rejects.toThrow('its room did not open')
    session.stood = true
    expect(await rooms.carry('tab', carried('heron'))).not.toBeNull()
    rooms.letGo('tab')
  })
})
