import type { Awareness } from 'y-protocols/awareness'
import type { LiveNote } from './ports'
import { account } from '../../accounts/src/api'
import { busy } from '../../ui-kit/src/api'
import {
  demoted,
  deviceAccent,
  deviceName,
  personFace,
  personName,
  rooms,
  TOO_LARGE_FOR_A_ROOM,
} from '../../collab/src/api'
import type { Carrying, Seen, Who } from '../../collab-rooms/src/api'
import { theme } from '../../theme/src/api'
import { log } from '../../platform/src/api'
import type { InkStroke } from '@orden/markdown/canvas'
import { type PlaneSurface, type Point } from '@orden/markdown/plane'

export interface Carry {
  noteId: string
  on: { note: LiveNote } | { surface: PlaneSurface } | { relay: true }
  carrying: Carrying
  gone: () => void
  held: () => void
  holds?: () => boolean
}
const coming = new Map<string, object>()
export async function carry(
  key: string,
  carried: Carry,
): Promise<{
  hand?: (at: Point | null, drawing: InkStroke | null) => void
  awareness?: Awareness
} | null> {
  const { signIn } = account
  if (!signIn || rooms.carried.has(key) || coming.has(key)) return null
  const mine = {}
  coming.set(key, mine)
  const code = await import('../../collab-rooms/src/api').catch(() => null)
  const wanted = coming.get(key) === mine
  if (wanted) coming.delete(key)
  if (!wanted || rooms.carried.has(key)) return null
  if (!code || !signIn.stands()) throw new Error('its room did not open')
  const { CarriedRoom, CarriedPlaneRoom } = code
  const entering = {
    noteId: carried.noteId,
    signIn,
    who: whoHere(),
    scheme: theme.current,
    onPeers: (count: number, seen?: Seen) => {
      rooms.heard(key, count, seen)
    },
    gone: () => {
      log('info', `live: ${carried.noteId} left its room to start again`)
      uncarry(key)
      carried.gone()
    },
    refused: () => {
      log('info', `live: ${carried.noteId} is too large for a room`)
      uncarry(key)
      busy.failed(TOO_LARGE_FOR_A_ROOM)
    },
    shut: (signedOut: boolean) => {
      log('info', `live: ${carried.noteId} was shut out of its room${signedOut ? ', signed out' : ''}`)
      uncarry(key)
      if (signedOut) void account.recheck()
    },
    demoted: () => {
      log('info', `live: ${carried.noteId} may only be read now`)
      void demoted(
        'note' in carried.on ? carried.on.note : null,
        () => uncarry(key),
        () => carried.gone(),
      )
    },
    holds: carried.holds ?? (() => true),
    carrying: {
      ...carried.carrying,
      met: async (...asked: Parameters<Carrying['met']>) => {
        const room = rooms.carried.get(key)?.room
        const met = await carried.carrying.met(...asked)
        if (met === 'hold') {
          queueMicrotask(() => {
            if (rooms.carried.get(key)?.room !== room) return
            uncarry(key)
            carried.held()
          })
        }
        return met
      },
    },
  }
  if ('surface' in carried.on) {
    const room = new CarriedPlaneRoom({ ...entering, surface: carried.on.surface })
    rooms.carried.set(key, { live: carried.on.surface, room })
    return { hand: room.hand.bind(room), awareness: room.awareness }
  }
  const live = 'note' in carried.on ? carried.on.note.live : NOBODY
  const room = new CarriedRoom({ ...entering, note: live })
  rooms.carried.set(key, { live, room, shown: () => room.shown() })
  return { awareness: room.awareness }
}
const NOBODY = { announce: () => undefined }
export function whoHere(): Who {
  return {
    name: deviceName('Browser'),
    accent: deviceAccent(),
    person: personName(),
    ...personFace(),
  }
}
export function uncarry(key: string): void {
  coming.delete(key)
  const carried = rooms.carried.get(key)
  if (!carried) return
  carried.room.leave()
  rooms.carried.delete(key)
  rooms.heard(key, 0)
}
