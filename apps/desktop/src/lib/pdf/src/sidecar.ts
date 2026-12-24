import { ChangedSince, type Read, wasOf } from '@orden/contracts'
import { log, look, oneWriteAt, type Reached } from '../../platform/src/api'
import { writeHighlights } from '../../file-writes/src/api'
import { frozen, type Held, leftAlone, readSheet, type Sheet, SIDECAR, writeSheet } from './highlights'

function sheetOf(path: Reached, read: Read): Sheet {
  if (read.kind !== 'unread') return readSheet(read.kind === 'text' ? read.text : '')
  log('warn', `highlights: ${path} could not be read`)
  return leftAlone('unreadable')
}
export const loadHighlights = async (path: Reached): Promise<Sheet> => sheetOf(path, await look(`${path}${SIDECAR}`))
const TRIES = 10
export async function editHighlights(path: Reached, change: (sheet: Sheet) => Sheet): Promise<Sheet | Held> {
  for (let tries = 1; ; tries += 1) {
    const done = await oneWriteAt(`${path}${SIDECAR}`, async (turn) => {
      const read = await look(`${path}${SIDECAR}`)
      const sheet = sheetOf(path, read)
      const held = frozen(sheet)
      if (held || read.kind === 'unread') return held
      const next = change(sheet)
      await turn.write(() => writeHighlights(`${path}${SIDECAR}`, writeSheet(next), wasOf(read)))
      return next
    }).catch((error: unknown) => {
      if (error instanceof ChangedSince && tries < TRIES) return null
      throw error
    })
    if (done) return done
  }
}
