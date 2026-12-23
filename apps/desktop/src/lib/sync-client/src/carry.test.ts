import { beforeEach, describe, expect, test, vi } from 'vitest'

const rooms = vi.hoisted(() => ({ carried: new Map<string, { room: { leave(): void } }>(), heard: vi.fn() }))
const made = vi.hoisted(() => ({ rooms: 0, left: 0 }))
const session = vi.hoisted(() => ({ stood: true, recheck: () => Promise.resolve() }))
const signIn = { stands: () => session.stood }
vi.mock('../../accounts/src/api', () => ({ account: { ...session, signIn } }))
vi.mock('../../collab/src/api', () => ({
  rooms,
  demoted: () => Promise.resolve(),
  deviceAccent: () => 'blue',
  deviceName: () => 'Phone',
  personFace: () => ({}),
  personName: () => undefined,
  TOO_LARGE_FOR_A_ROOM: 'too large',
}))
vi.mock('../../ui-kit/src/api', () => ({ busy: { failed: () => undefined } }))
vi.mock('../../theme/src/api', () => ({ theme: { current: 'light' } }))
vi.mock('../../collab-rooms/src/api', () => {
  class Room {
    readonly awareness = {}
    constructor() {
      made.rooms += 1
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
const { carry, uncarry } = await import('./carry')

function carried(noteId: string) {
  return {
    noteId,
    on: { relay: true } as const,
    carrying: {} as never,
    gone: () => undefined,
  }
}
const open = () => made.rooms - made.left
beforeEach(() => {
  rooms.carried.clear()
  made.rooms = 0
  made.left = 0
})
describe('a note opened and closed again and again', () => {
  test('keeps no room open once it is closed, however soon it closes', async () => {
    for (let at = 0; at < 50; at++) {
      const coming = carry('tab', carried('heron'))
      uncarry('tab')
      expect(await coming).toBeNull()
      const entered = carry('tab', carried('heron'))
      await entered
      expect(open()).toBe(1)
      uncarry('tab')
    }
    expect(open()).toBe(0)
    expect(rooms.carried.size).toBe(0)
  })
  test('asked twice before its room comes, opens it once', async () => {
    const both = await Promise.all([carry('tab', carried('heron')), carry('tab', carried('heron'))])
    expect(both.filter(Boolean)).toHaveLength(1)
    expect(made.rooms).toBe(1)
    uncarry('tab')
  })
  test('whose room did not open says so, and its next try opens it', async () => {
    const coming = carry('tab', carried('heron'))
    session.stood = false
    await expect(coming).rejects.toThrow('its room did not open')
    session.stood = true
    expect(await carry('tab', carried('heron'))).not.toBeNull()
    uncarry('tab')
  })
})
