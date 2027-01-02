// @vitest-environment jsdom
import { HERE, type Into } from '@orden/contracts'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Payload } from '../../files-out/src/api'

const handed: Payload[] = []
const printed = vi.hoisted(() => [] as string[])
const given = vi.hoisted(() => [] as unknown[])
const pdf = vi.hoisted(() => ({ supported: false }))
vi.mock('../../platform/src/tauri', () => ({
  isNative: true,
  isMobile: false,
  get isDesktop() {
    return pdf.supported
  },
}))
vi.mock('./image', () => ({ toImages: () => Promise.resolve([new Uint8Array([1])]) }))
vi.mock('../../files-out/src/api', () => ({
  deliver: (_name: string, _extension: string, _label: string, payload: Payload, answer: unknown) => {
    handed.push(payload)
    given.push(answer)
    return Promise.resolve('/out/Trip.md')
  },
}))
vi.mock('../../files-out/src/save', () => ({
  chooseTarget: (...args: unknown[]) => {
    given.push(args[3])
    return Promise.resolve(null)
  },
}))
vi.mock('../../files-out/src/frame', () => ({
  printInFrame: (sheet: string) => {
    printed.push(sheet)
    return Promise.resolve()
  },
}))
vi.mock('../../platform/src/bytes', () => ({
  fileBytes: (path: string) =>
    path.includes('gone') ? Promise.reject(new Error('gone')) : Promise.resolve(new Uint8Array([1])),
}))
vi.mock('./pictures', () => ({
  readPictures: (sources: readonly string[]) =>
    Promise.resolve(
      sources
        .filter((src) => !src.includes('gone'))
        .map((src) => ({
          src,
          name: 'image.png',
          mime: 'image/png',
          bytes: new Uint8Array([1]),
        })),
    ),
}))
const { runExport } = await import('./run')
const { CONTENT_POLICY: policy, INLINED_POLICY } = await import('../../files-out/src/api')
const { EXPORT_FORMATS, EXPORT_VARIANTS } = await import('../../export-formats/src/api')
const { busy } = await import('../../ui-kit/src/api')
beforeEach(() => {
  handed.length = 0
})
test('markdown with pictures links a picture under the name it landed at', async () => {
  await runExport(
    'md-assets',
    {
      source: '# Trip\n\n![](image.png)\n',
      name: 'Trip.md',
      path: '/space/Trip.md',
    },
    { policy },
    undefined,
  )
  const payload = handed[0]
  if (!payload || !('files' in payload)) throw new Error('no files were handed over')
  expect(payload.files[0]?.body).toContain('](assets/image.png)')
  const text = payload.relink?.(new Map([['assets/image.png', 'assets/image 2.png']]))
  expect(text).toContain('](<assets/image 2.png>)')
  expect(text).not.toContain('](assets/image.png)')
})
test('a page with its pictures goes out in pieces, each picture written in, never one string', async () => {
  await runExport(
    'html',
    {
      source: '# Trip\n\n![a](a.png)\n\n![b](b.png)\n',
      name: 'Trip.md',
      path: '/space/Trip.md',
    },
    { policy },
    undefined,
  )
  const payload = handed[0]
  if (!payload || !('pieces' in payload)) throw new Error('the page was not handed over in pieces')
  const page = await payload.pieces.text()
  expect(page).toContain('src="data:image/png;base64,AQ=="')
  expect(page).not.toContain('src="a.png"')
  expect(page).not.toContain('src="b.png"')
})
test('a markdown export takes its pictures from the note as Orden finds them', async () => {
  await runExport(
    'md',
    { source: 'see ![[a.png]] here\n', name: 'Trip.md', path: '/space/Trip.md' },
    { policy, picturesWritten: (source) => source.replace('![[a.png]]', '![](att/a.png)') },
    undefined,
  )
  const payload = handed[0]
  if (!payload || !('text' in payload)) throw new Error('no text was handed over')
  expect(payload.text).toBe('see ![](att/a.png) here\n')
})
test('a document export takes its pictures from the note as Orden finds them', async () => {
  const asked: string[] = []
  await runExport(
    'md-assets',
    { source: 'see ![[a.png]] here\n', name: 'Trip.md', path: '/space/Trip.md' },
    {
      policy,
      picturesWritten: (source) => {
        asked.push(source)
        return source.replace('![[a.png]]', '![](att/a.png)')
      },
    },
    undefined,
  )
  const payload = handed[0]
  if (!payload || !('files' in payload)) throw new Error('no files were handed over')
  expect(asked).toEqual(['see ![[a.png]] here\n'])
  expect(payload.files[0]?.body).toContain('see ![](assets/image.png) here')
})
test('a PDF handed an answer is never printed in front of the reader: one that cannot be written to the path fails', async () => {
  printed.length = 0
  const answer = () => Promise.resolve('/agent/Trip.pdf')
  const note = { source: '# Trip\n', name: 'Trip.md', path: HERE as Into }
  await expect(runExport('pdf', note, { policy }, answer)).rejects.toThrow()
  expect(printed).toEqual([])
})
test('a PDF wears the look it was asked for on paper too', async () => {
  for (const scheme of ['light', 'dark'] as const) {
    printed.length = 0
    await runExport('pdf', { source: '# Trip\n', name: 'Trip.md', path: HERE }, { policy, scheme }, undefined)
    expect(printed[0]).toContain(`data-theme="${scheme}"`)
    expect(printed[0]).not.toContain('media="print"')
  }
})
test('every format that carries pictures says how many it could not', async () => {
  const gone = 'https://far.test/gone.png'
  const note = {
    source: `# Trip\n\n![](gone.png)\n\n![](${gone})\n\n![](here.png)\n`,
    name: 'Trip.md',
    path: HERE as Into,
  }
  const said: Record<string, string | null> = {}
  for (const id of ['pdf', 'html', 'md-assets', 'textbundle', 'docx', 'rtf', 'epub', 'jpg', 'png'] as const) {
    busy.troubles.only()
    await runExport(id, note, { policy }, undefined)
    said[id] = busy.trouble
  }
  const one = '1 attachment was missing from the export or could not be read'
  const two = '2 attachments were missing from the export or could not be read'
  expect(said).toEqual({
    pdf: one,
    html: one,
    'md-assets': one,
    textbundle: one,
    docx: two,
    rtf: two,
    epub: two,
    jpg: two,
    png: two,
  })
})
test('a page for an agent names the host of what lies elsewhere and asks nobody for it', async () => {
  const asked = vi.fn(() => Promise.reject(new Error('nobody is asked')))
  vi.stubGlobal('fetch', asked)
  const away = ['![](https://far.test/a.png)', '![](https%3A//far.test/b.png)', '![[https://far.test/c.mp4]]']
  const source = ['# Trip', '![](here.png)', ...away, '![](https:/far.test/d.png)'].join('\n\n')
  await runExport('html', { source, name: 'Trip.md', path: HERE }, { policy: INLINED_POLICY }, undefined)
  const [payload] = handed
  if (!payload || !('pieces' in payload)) throw new Error('the page was not handed over in pieces')
  const page = await payload.pieces.text()
  expect(asked).not.toHaveBeenCalled()
  expect(page.match(/>far\.test<\/span>/g)).toHaveLength(away.length)
  expect(page).not.toContain('<video')
  expect(page).toContain('src="data:image/png;base64,AQ=="')
  vi.unstubAllGlobals()
})
test('every format hands the answer it was given to the dialog it opens', async () => {
  const answer = () => Promise.resolve('/agent/Trip')
  const note = { source: '# Trip\n\n![](image.png)\n', name: 'Trip.md', path: '/space/Trip.md' }
  const missed: string[] = []
  pdf.supported = true
  for (const { id } of [...EXPORT_FORMATS, ...EXPORT_VARIANTS]) {
    given.length = 0
    await runExport(id, note, { policy }, answer).catch(() => null)
    if (given.length === 0 || given.some((one) => one !== answer)) missed.push(id)
  }
  pdf.supported = false
  expect(missed).toEqual([])
})
