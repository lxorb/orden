import { downloadStarted } from '../../../downloads/src/api'
import { answer, frameWord, method } from '../../../platform/src/api'
import { chooseFiles } from '../../../ui-controls/src/api'
import { time } from '../time.svelte'
import { csvOf, jsonOf, recordsIn } from '../written'

const NAME = 'Time'
export async function handOut(name: string, mime: string, text: string): Promise<boolean | null> {
  const out = method('handOut')
  if (!out) return null
  const said = await frameWord()
  if (!said) return null
  return new Promise((done) => {
    answer('__ordenHandedOut', (saved: unknown) => {
      answer('__ordenHandedOut', undefined)
      done(saved === true)
    })
    if (!out(said, name, mime, text)) {
      answer('__ordenHandedOut', undefined)
      done(false)
    }
  })
}
function download(name: string, mime: string, text: string) {
  downloadStarted(name)
  const url = URL.createObjectURL(new Blob([text], { type: mime }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
async function kept(extension: string, mime: string, text: string): Promise<string | null> {
  const name = `${NAME}.${extension}`
  const handed = await handOut(name, mime, text)
  if (handed === false) return null
  if (handed === null) download(name, mime, text)
  return `Saved ${name}`
}
export const exportCsv = (): Promise<string | null> =>
  kept('csv', 'text/csv', csvOf(time.spans, time.activities, Date.now()))
export const exportJson = (): Promise<string | null> => kept('json', 'application/json', jsonOf(time.everything()))
export async function importJson(): Promise<string | null> {
  const [file] = await chooseFiles({ accept: '.json,application/json' })
  if (!file) return null
  const records = recordsIn(await file.text())
  if (!records) return `${file.name} holds no time`
  const brought = time.bring(records)
  return `Imported ${String(brought)} ${brought === 1 ? 'entry' : 'entries'}`
}
export async function importWatch(): Promise<string | null> {
  const files = await chooseFiles({ multiple: true })
  if (!files.length) return null
  const [{ gatherFiles }, { healthStore }] = await Promise.all([
    import('../health-import'),
    import('../health-store.svelte'),
  ])
  const got = await gatherFiles(files)
  await healthStore.keep(got.readings, got.workouts)
  const could = got.failed.length ? `, ${String(got.failed.length)} could not be read` : ''
  return `Imported ${String(got.read)} ${got.read === 1 ? 'file' : 'files'}${could}`
}
