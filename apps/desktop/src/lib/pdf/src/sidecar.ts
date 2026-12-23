import { log, invoke, type Reached } from '../../platform/src/api'
import { writeHighlights } from '../../file-writes/src/api'
import { frozen, type Held, leftAlone, readSheet, type Sheet, writeSheet } from './highlights'

export async function loadHighlights(path: Reached): Promise<Sheet> {
  const text = await invoke<string>('read_highlights', { path }).catch((error: unknown) => {
    log('warn', `highlights: ${path} - ${String(error)}`)
    return null
  })
  return text === null ? leftAlone('unreadable') : readSheet(text)
}
let turn: Promise<unknown> = Promise.resolve()
export function editHighlights(path: Reached, change: (sheet: Sheet) => Sheet): Promise<Sheet | Held> {
  const done = turn.then(async () => {
    const sheet = await loadHighlights(path)
    const held = frozen(sheet)
    if (held) return held
    const next = change(sheet)
    await writeHighlights(path, writeSheet(next))
    return next
  })
  turn = done.catch(() => undefined)
  return done
}
