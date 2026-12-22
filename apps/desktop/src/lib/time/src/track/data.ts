import { giveOut } from '../../../downloads/src/api'
import { chooseFiles } from '../../../ui-controls/src/api'
import { time } from '../time.svelte'
import { csvOf, jsonOf, recordsIn } from '../written'

const NAME = 'Time'
async function kept(extension: string, mime: string, text: string): Promise<string | null> {
  const name = `${NAME}.${extension}`
  const saved = await giveOut(name, new Blob([text], { type: mime }))
  return saved ? `Saved ${saved}` : null
}
export const exportCsv = (): Promise<string | null> =>
  kept('csv', 'text/csv', csvOf(time.spans, time.activities, Date.now()))
export const exportJson = (): Promise<string | null> => kept('json', 'application/json', jsonOf(time.everything()))
export async function importJson(): Promise<string | null> {
  const [file] = await chooseFiles({ accept: '.json,application/json' })
  if (!file) return null
  const records = recordsIn(await file.text())
  if (!records) return `${file.name} holds no time`
  const brought = await time.bring(records)
  return `Imported ${String(brought)} ${brought === 1 ? 'entry' : 'entries'}`
}
