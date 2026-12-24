import { unawaited } from '@orden/contracts'
import { ifFree, locksHere, log, oneAtATime } from '../../../platform/src/api'
import { type NoteDoc, workspace } from '../../../workspace/src/api'
import { onAccount, spaceAt } from './home'
import type { Hand, Microphone } from './microphone'
import { pieces, whoRecords } from './pieces'

export const UNSAVED = 'That recording could not be saved.'
export interface Owner {
  readonly by: 'lock' | 'page'
  readonly letGo: () => void
}
const here = new Set<string>()
export async function own(id: string): Promise<Owner | 'taken'> {
  if (here.has(id)) return 'taken'
  here.add(id)
  let release = (): void => undefined
  const holding = new Promise<void>((done) => (release = done))
  const locks = await locksHere()
  const answer = locks ? await ifFree(locks, `orden:recording:${id}`, () => holding) : 'broken'
  const letGo = () => {
    here.delete(id)
    release()
  }
  if (answer !== 'taken') return { by: answer === 'held' ? 'lock' : 'page', letGo }
  letGo()
  return 'taken'
}
export interface Take<M extends Microphone = Microphone> {
  readonly id: string
  readonly microphone: M
  readonly into: string
  readonly owes: boolean
  stop(): Promise<void>
  drop(): Promise<void>
  letGo(): void
}
export async function take<M extends Microphone>(
  note: NoteDoc | null,
  path: string,
  over: (why: string) => void,
  hears: (piece: Hand, over: (why: string) => void) => Promise<M>,
): Promise<Take<M>> {
  const id = crypto.randomUUID()
  const started = Date.now()
  const owed: { at: number; blob: Blob; type: string }[] = [{ at: 0, blob: new Blob(), type: '' }]
  let next = 1
  let into = path
  let account = whoRecords()
  let space = spaceAt(path)
  const where = () => {
    const at = note?.path ?? into
    if (at !== into || !onAccount(space)) space = spaceAt(at)
    return (into = at)
  }
  const land = oneAtATime(async () => {
    try {
      account ??= whoRecords()
      const now = { account: account ?? null, into: where(), space, written: Date.now() }
      const rows = await Promise.all(
        owed.map(async ({ at, blob, type }) => ({ ...now, id, at, started, type, bytes: await blob.arrayBuffer() })),
      )
      await pieces.put(rows)
      owed.splice(0, rows.length)
    } catch (error) {
      log('warn', `a piece of a recording waits: ${String(error)}`)
    }
  })
  const landed = async () => {
    await land()
    if (owed.length) throw new Error(UNSAVED)
  }
  const owner = await own(id)
  let close = (): void => undefined
  if (note) unawaited(workspace.whileHeld(note, () => new Promise<void>((done) => (close = done))))
  const letGo = () => {
    if (owner !== 'taken') owner.letGo()
    close()
  }
  try {
    await landed()
    const microphone = await hears((blob, type) => {
      owed.push({ at: next++, blob, type })
      void land()
    }, over)
    return {
      id,
      microphone,
      get into() {
        return where()
      },
      get owes() {
        return owed.length > 0
      },
      stop: async () => {
        await microphone.stop()
        owed.push({ at: next++, blob: new Blob(), type: microphone.type })
        await landed()
      },
      drop: async () => {
        await microphone.stop()
        await land()
        await pieces
          .drop(id)
          .catch((error: unknown) => log('warn', `a recording stays: ${String(error)}`))
          .finally(letGo)
      },
      letGo,
    }
  } catch (error) {
    letGo()
    throw error
  }
}
