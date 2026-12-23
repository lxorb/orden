import { unawaited } from '@orden/contracts'
import { holdIfFree, log, oneAtATime } from '../../../platform/src/api'
import { type NoteDoc, workspace } from '../../../workspace/src/api'
import { listen } from './microphone'
import { pieces } from './pieces'

export const UNSAVED = 'That recording could not be saved.'
export const turnOf = (id: string): string => `orden:recording:${id}`
export interface Take {
  readonly id: string
  readonly into: string
  readonly owes: boolean
  stop(): Promise<void>
  letGo(): void
}
export async function take(note: NoteDoc, path: string, full: () => void): Promise<Take> {
  const id = crypto.randomUUID()
  const started = Date.now()
  const owed: { at: number; blob: Blob; type: string }[] = [{ at: 0, blob: new Blob(), type: '' }]
  let next = 1
  let into = path
  const where = () => (into = note.path ?? into)
  const land = oneAtATime(async () => {
    try {
      const rows = await Promise.all(
        owed.map(async ({ at, blob, type }) => {
          const bytes = await blob.arrayBuffer()
          return { id, at, into: where(), started, type, bytes }
        }),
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
  const free = await holdIfFree(turnOf(id))
  let close = (): void => undefined
  unawaited(workspace.whileHeld(note, () => new Promise<void>((done) => (close = done))))
  const letGo = () => {
    free?.()
    close()
  }
  try {
    await landed()
    const microphone = await listen((blob, type) => {
      owed.push({ at: next++, blob, type })
      void land()
    }, full)
    return {
      id,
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
      letGo,
    }
  } catch (error) {
    letGo()
    throw error
  }
}
