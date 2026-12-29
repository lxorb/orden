import type { PickedFile } from '@orden/contracts'
import JSZip from 'jszip'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { insideFolder, sourcesFrom } from './sources'

const words = (body: string) => new TextEncoder().encode(body)
function picked(path: string, bytes: Uint8Array): PickedFile {
  return {
    name: path.split('/').pop() ?? path,
    webkitRelativePath: path,
    arrayBuffer: async () => bytes.slice().buffer,
  }
}
const loose = (name: string, bytes: Uint8Array): PickedFile => ({
  name,
  webkitRelativePath: '',
  arrayBuffer: async () => bytes.slice().buffer,
})
async function zipped(entries: Record<string, string | Uint8Array>): Promise<Uint8Array> {
  const zip = new JSZip()
  for (const [path, body] of Object.entries(entries)) zip.file(path, body)
  return zip.generateAsync({ type: 'uint8array' })
}
describe('the files behind what was picked', () => {
  test('keep a zip whole beside the note that links it in a folder of markdown', async () => {
    const code = await zipped({ 'README.md': '# the code readme', 'src/index.md': 'code' })
    const sources = await sourcesFrom(
      insideFolder([
        picked('Notes/Notes.md', words('See [code](attachments/code.zip).')),
        picked('Notes/README.md', words('# my readme')),
        picked('Notes/attachments/code.zip', code),
      ]),
    )
    expect(sources.map((one) => one.path).sort()).toEqual(['Notes.md', 'README.md', 'attachments/code.zip'])
  })
  test('keep a zip whole beside the note that links it in a zip of markdown', async () => {
    const code = await zipped({ 'README.md': '# the code readme', 'src/index.md': 'code' })
    const exported = await zipped({
      'Notes.md': 'See [code](attachments/code.zip).',
      'attachments/code.zip': code,
    })
    const sources = await sourcesFrom([loose('Export.zip', exported)])
    expect(sources.map((one) => one.path).sort()).toEqual(['Notes.md', 'attachments/code.zip'])
  })
  test('open the parts of a Notion export, zipped together or picked as a folder', async () => {
    const one = await zipped({ 'Plan.md': '# Plan' })
    const two = await zipped({ 'Kit.md': '# Kit' })
    const whole = await zipped({ 'Export-Part-1.zip': one, 'Export-Part-2.zip': two })
    const fromZip = await sourcesFrom([loose('Export.zip', whole)])
    const fromFolder = await sourcesFrom(
      insideFolder([
        picked('Export/Export-Part-1.zip', one),
        picked('Export/Export-Part-2.zip', two),
        picked('Export/.DS_Store', words('')),
      ]),
    )
    expect(fromZip.map((each) => each.path).sort()).toEqual(['Kit.md', 'Plan.md'])
    expect(fromFolder.map((each) => each.path).sort()).toEqual(['.DS_Store', 'Kit.md', 'Plan.md'])
  })
  test('keep the time a zip says they were changed at, on the clock of the computer, and none where it says none', async () => {
    vi.stubEnv('TZ', 'America/Los_Angeles')
    onTestFinished(() => void vi.unstubAllEnvs())
    const zip = new JSZip()
    zip.file('A.md', '# A', { date: new Date(Date.UTC(2026, 6, 2, 9, 30)) })
    zip.file('B.md', '# B', { date: new Date(Date.UTC(1980, 0, 1)) })
    const sources = await sourcesFrom([loose('Notes.zip', await zip.generateAsync({ type: 'uint8array' }))])
    expect(sources.map((one) => one.times?.modified)).toEqual([new Date(2026, 6, 2, 9, 30).getTime(), undefined])
  })
  test('are not read from a zip of 2 GB, which is told as too big, while a film of that size comes in unread', async () => {
    const huge = (name: string, head: string): PickedFile => ({
      name,
      webkitRelativePath: '',
      size: 2 ** 31,
      slice: () => ({ arrayBuffer: async () => words(head).slice().buffer }),
      arrayBuffer: () => Promise.reject(new Error('The requested file could not be read')),
    })
    await expect(sourcesFrom([huge('Export.zip', 'PK\u0003\u0004')])).rejects.toThrow(
      'That export is too big to read in one go.',
    )
    expect((await sourcesFrom([huge('Trip.mp4', 'ftyp')])).map((one) => one.path)).toEqual(['Trip.mp4'])
  })
})
