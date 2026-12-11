import { chooseFiles } from '../../ui-controls/src/api'
import { deliver } from '../../files-out/src/api'
import { time } from './time.svelte'
import { csvOf, jsonOf, recordsIn } from './written'

const NAME = 'Time'
export async function exportCsv(): Promise<void> {
  const text = csvOf(time.spans, time.activities, Date.now())
  await deliver(NAME, 'csv', 'Spreadsheet', { text, mime: 'text/csv' }, undefined)
}
export async function exportJson(): Promise<void> {
  await deliver(NAME, 'json', 'JSON', { text: jsonOf(time.everything()), mime: 'application/json' }, undefined)
}
export async function importJson(): Promise<number | null> {
  const [file] = await chooseFiles({ accept: '.json,application/json' })
  if (!file) return null
  const records = recordsIn(await file.text())
  return records ? time.bring(records) : null
}
