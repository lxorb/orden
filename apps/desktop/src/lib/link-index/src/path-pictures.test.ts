// @vitest-environment jsdom
import { EVERYWHERE, type Reach } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'
import { renderMarkdown } from '@orden/markdown'
import { noteLinks } from '@orden/editor/note-links'
import { withLook } from '../../../../test/look'
import { scanNote } from '@orden/scan/note'

const ROOT = '/space'
const OTHER = '/home-space'
const SCAN = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg=='
const CAT = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
vi.mock('../../export/src/image', () => ({
  toImages: (html: string) => Promise.resolve([new TextEncoder().encode(html)]),
}))
const landing = (path: string) =>
  path
    .split('/')
    .reduce<string[]>((at, one) => (one === '..' ? at.slice(0, -1) : [...at, one]), [])
    .join('/')
const rootOf = (path: string) => [ROOT, OTHER].find((root) => path.startsWith(`${root}/`)) ?? null
const heldAt = (path: string) => ({ root: rootOf(landing(path)), written: rootOf(path), path: landing(path) })
const delivered = vi.hoisted(() => [] as unknown[])
vi.mock('../../files-out/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../files-out/src/api')>()),
  deliver: (...args: unknown[]) => {
    delivered.push(args[3])
    return Promise.resolve('/out/Day.html')
  },
}))
const NOTES: Record<string, string> = {
  'Journal/Day.md': '# Day\n\n![[trips/cat.png]]\n',
  'Journal/Secret.md': '# Secret\n\nhushed words\n',
  'Journal/Middle.md': '# Middle\n\nmiddle words\n\n![[Secret]]\n',
}
const FILES = ['trips/cat.png', 'home/cat.png']
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  assetPath: (url: string) =>
    /^(?:asset:\/\/localhost\/|https?:\/\/asset\.localhost\/)/i.test(url)
      ? decodeURIComponent(url.replace(/^[a-z]+:\/\/(asset\.)?localhost\//i, ''))
      : null,
  invoke: withLook((command: string, args?: { root?: string; path?: string }) =>
    Promise.resolve(
      command === 'held_at'
        ? heldAt(args?.path ?? '')
        : command === 'read_asset' && args?.path?.endsWith('.png')
          ? `data:image/png;base64,${landing(args.path).startsWith(`${OTHER}/`) ? SCAN : CAT}`
          : command === 'read_note'
            ? NOTES[args?.path?.slice(ROOT.length + 1) ?? '']
            : command === 'scan_links'
              ? args?.root === OTHER
                ? { notes: [], files: ['Private/scan.png'] }
                : {
                    notes: Object.entries(NOTES).map(([path, content]) => scanNote(path, content)),
                    files: FILES,
                  }
              : undefined,
    ),
  ),
}))
const { links, notePicture } = await import('./api')
const { startup } = await import('../../launch/src/api')
const exports = await import('../../export/src/api')
const { renderOptions } = exports
const { withPictures } = await import('../../reading/src/render')
void startup.shown()
await links.build(ROOT)
const DAY = `${ROOT}/Journal/Day.md`
describe('a picture embedded by its path in the space, from a note in a folder', () => {
  test('Orden itself writes the space path when two pictures share a name', () => {
    const index = {
      notes: [],
      files: FILES,
      path: 'Journal/Day.md',
      read: () => Promise.resolve(null),
    }
    expect(noteLinks(index, ['trips/cat.png'], (target) => `[[${target.name}]]`)).toBe('![[trips/cat.png]]')
  })
  test('the reading view shows the picture at that path in the space', () => {
    const html = withPictures(renderMarkdown('![[trips/cat.png]]'), {
      path: DAY,
      text: NOTES['Journal/Day.md'] ?? '',
    })
    expect(html).toContain(`${ROOT}/trips/cat.png`)
    expect(html).not.toContain('Journal/trips')
  })
  test('the editor shows the picture at that path in the space', () => {
    expect(notePicture('trips/cat.png', DAY, '')).toContain(`${ROOT}/trips/cat.png`)
  })
  test('the export carries the picture at that path in the space', async () => {
    const options = await renderOptions(
      { source: NOTES['Journal/Day.md'] ?? '', name: 'Day.md', path: DAY, trusted: true },
      EVERYWHERE,
    )
    expect(await options.resolveImage?.('trips/cat.png')).toBe(`${ROOT}/trips/cat.png`)
  })
})
describe('a picture of another space named in a note', () => {
  links.spaceOf = (path) => [ROOT, OTHER].find((root) => path.startsWith(`${root}/`)) ?? null
  const SCANNED = `${OTHER}/Private/scan.png`
  const NAMES = [
    `![](${SCANNED})`,
    '![](../../home-space/Private/scan.png)',
    `![[${SCANNED}]]`,
    `<img src="${SCANNED}">`,
    `![](${OTHER}/Private/unlisted.png)`,
    `![](${ROOT}/../home-space/Private/scan.png)`,
    `![](http://asset.localhost/${encodeURIComponent(SCANNED)})`,
    `<img src="asset://localhost/${encodeURIComponent(SCANNED)}">`,
  ]
  const ODD = [
    `![](file://${SCANNED})`,
    `![](${ROOT}/%2e%2e/home-space/Private/scan.png)`,
    `![](${OTHER}/Private/scan%2Epng)`,
  ]
  const work = (path: string) => path.startsWith(`${ROOT}/`)
  const noteNaming = (named: string) => ({
    source: `# Day\n\n${named}\n\n![](../trips/cat.png)\n\n![[Secret]]\n`,
    name: 'Day.md',
    path: DAY,
    trusted: true,
  })
  const hex = (base64: string) => Buffer.from(base64, 'base64').toString('hex')
  async function carried(named: string, reach: Reach): Promise<string[]> {
    const note = noteNaming(named)
    const { runExport } = await exports.exporters()
    const out: string[] = []
    for (const id of ['rtf', 'html'] as const) {
      await runExport(id, note, await renderOptions(note, reach), undefined)
      const payload = delivered.at(-1) as { text?: string; pieces?: Blob }
      out.push(payload.text?.replace(/\s+/g, '') ?? (await payload.pieces?.text()) ?? '')
    }
    const drawn = await exports.notePicture(note, 800, 'light', reach)
    out.push(new TextDecoder().decode(drawn ?? new Uint8Array()))
    return out.map((text) =>
      [SCAN, CAT, 'hushed']
        .filter((one) => text.includes(one) || text.includes(hex(one)) || text.includes(hex(btoa(one))))
        .join(' '),
    )
  }
  test('is carried, bytes and all, into the reader’s own export of that note, however it is named', async () => {
    for (const named of NAMES) {
      expect((await carried(named, EVERYWHERE)).slice(0, 2), named).toEqual([`${SCAN} ${CAT}`, `${SCAN} ${CAT} hushed`])
    }
  })
  test('is left out, bytes and all, of an export or a drawing made for a reach without its space, however it is named', async () => {
    for (const named of [...NAMES, ...ODD]) {
      expect(await carried(named, work), named).toEqual([CAT, `${CAT} hushed`, `${CAT} hushed`])
    }
  })
  test('an embedded note outside the reach is left out of the export and the drawing, as its pictures are, at any depth', async () => {
    const open = (path: string) => work(path) && path !== `${ROOT}/Journal/Secret.md`
    expect(await carried(NAMES[0] ?? '', open)).toEqual(Array(3).fill(CAT))
    const { runExport } = await exports.exporters()
    const note = { ...noteNaming(''), source: '# Day\n\n![[Middle]]\n' }
    await runExport('html', note, await renderOptions(note, open), undefined)
    const html = (await (delivered.at(-1) as { pieces: Blob }).pieces.text()).replace(/\s+/g, ' ')
    expect([html.includes('middle words'), html.includes('hushed')]).toEqual([true, false])
  })
  test('a page made for a reach loads nothing it has not written in: no address in its styles, and a policy that allows none', async () => {
    const styled = `<div style="background:url('asset://localhost/${encodeURIComponent(SCANNED)}')">a</div>\n\n<style>p{background:url(file://${SCANNED})}</style>\n`
    const note = { ...noteNaming(''), source: `# Day\n\n${styled}` }
    const { runExport } = await exports.exporters()
    const page = async (reach: Reach) => {
      await runExport('html', note, await renderOptions(note, reach), undefined)
      const html = await (delivered.at(-1) as { pieces: Blob }).pieces.text()
      const policy = /Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1] ?? ''
      return [html.includes('home-space'), /img-src[^;]*(\*|http|asset)/.test(policy)]
    }
    expect(await page(work)).toEqual([false, false])
    expect(await page(EVERYWHERE)).toEqual([true, true])
  })
})
