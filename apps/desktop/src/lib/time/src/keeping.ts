import { deliver } from '../../files-out/src/api'
import { time } from './time.svelte'
import { csvOf, jsonOf } from './written'
export { importJson } from './track/data'

const NAME = 'Time'
export async function exportCsv(): Promise<void> {
  const text = csvOf(time.spans, time.activities, Date.now())
  await deliver(NAME, 'csv', 'Spreadsheet', { text, mime: 'text/csv' }, undefined)
}
export async function exportJson(): Promise<void> {
  await deliver(NAME, 'json', 'JSON', { text: jsonOf(time.everything()), mime: 'application/json' }, undefined)
}
