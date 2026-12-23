import { beforeEach, describe, expect, test, vi } from 'vitest'

const calls: { command: string; args: Record<string, unknown> }[] = []
const handed: { name: string; blob: Blob }[] = []
let answer: boolean | null = true
vi.mock('../../platform/src/tauri', () => ({
  isNative: true,
  isMobile: true,
  isDesktop: false,
  folderOf: (path: string) => path.replace(/[\\/][^\\/]*$/, ''),
  joinPath: (dir: string, relative: string) => `${dir}/${relative}`,
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    calls.push({ command, args })
    if (command === 'spaces_root') return Promise.resolve('/phone/spaces')
    if (command === 'look_note') return Promise.resolve({ kind: 'unread' })
    if (typeof args.fresh === 'string') return Promise.resolve('Trip 2.md')
    return Promise.resolve(undefined)
  },
}))
vi.mock('../../platform/src/hand-out', () => ({
  handsOut: () => true,
  handOut: (name: string, blob: Blob) => {
    handed.push({ name, blob })
    return Promise.resolve(answer)
  },
}))
vi.mock('../../link-index/src/api', () => ({ links: { noteSaved: () => undefined, cameBack: () => undefined } }))
const { deliver } = await import('./save')
const writes = () => calls.filter((one) => one.command.startsWith('write'))
beforeEach(() => {
  calls.length = 0
  handed.length = 0
  answer = true
})
describe('an export on a phone', () => {
  test('goes to the phone’s own save screen, never into the app’s own folder', async () => {
    expect(await deliver('Trip', 'md', 'Markdown', { text: '# Trip', mime: 'text/markdown' }, undefined)).toBe(
      'Trip.md',
    )
    expect(handed.map((one) => one.name)).toEqual(['Trip.md'])
    expect(handed[0]?.blob.type).toBe('text/markdown')
    expect(await handed[0]?.blob.text()).toBe('# Trip')
    expect(writes()).toEqual([])
    expect(calls.map((one) => one.command)).not.toContain('spaces_root')
  })
  test('bytes and pieces go out as they are', async () => {
    await deliver('Trip', 'png', 'PNG', { bytes: new Uint8Array([1, 2, 3]), mime: 'image/png' }, undefined)
    await deliver('Trip', 'html', 'HTML', { pieces: new Blob(['<p>'], { type: 'text/html' }) }, undefined)
    expect(handed.map((one) => one.name)).toEqual(['Trip.png', 'Trip.html'])
    expect([...new Uint8Array(await (handed[0]?.blob ?? new Blob()).arrayBuffer())]).toEqual([1, 2, 3])
    expect(await handed[1]?.blob.text()).toBe('<p>')
  })
  test('several files go out as one zip, since a save screen takes one file', async () => {
    await deliver(
      'Trip',
      'png',
      'PNG',
      {
        files: [
          { path: 'Trip 1.png', body: new Uint8Array([1]) },
          { path: 'Trip 2.png', body: new Uint8Array([2]) },
          { path: '../away.png', body: new Uint8Array([3]) },
        ],
      },
      undefined,
    )
    expect(handed.map((one) => one.name)).toEqual(['Trip.zip'])
    const { default: JSZip } = await import('jszip')
    const zip = await JSZip.loadAsync(await (handed[0]?.blob ?? new Blob()).arrayBuffer())
    expect(Object.keys(zip.files).sort()).toEqual(['Trip 1.png', 'Trip 2.png'])
  })
  test('leaving the save screen saves nothing and says so', async () => {
    answer = false
    expect(await deliver('Trip', 'md', 'Markdown', { text: '# Trip', mime: 'text/markdown' }, undefined)).toBeNull()
    expect(writes()).toEqual([])
  })
  test('a phone with no save screen to hand to keeps the export in its own Exports folder, at the name it was given there', async () => {
    answer = null
    expect(await deliver('Trip', 'md', 'Markdown', { text: '# Trip', mime: 'text/markdown' }, undefined)).toBe(
      '/phone/spaces/Exports/Trip 2.md',
    )
    const wanted = '/phone/spaces/Exports/Trip.md'
    expect(writes().map((one) => one.args)).toEqual([
      { path: wanted, fresh: wanted, taken: 'next', bytes: new TextEncoder().encode('# Trip') },
    ])
  })
  test('a bundle goes out as one pack whose only top entry is the bundle, and is kept as that pack where nothing takes it', async () => {
    const files = [
      { path: 'text.md', body: '# Trip' },
      { path: 'assets/a.png', body: new Uint8Array([1, 2]) },
    ]
    const sent = () => deliver('Trip', 'textbundle', 'TextBundle', { files, pack: 'textpack' }, undefined)
    expect(await sent()).toBe('Trip.textpack')
    const bytes = new Uint8Array(await (handed[0]?.blob ?? new Blob()).arrayBuffer())
    const { default: JSZip } = await import('jszip')
    const zip = await JSZip.loadAsync(bytes)
    expect(zip.file(/./).map((one) => one.name)).toEqual(['Trip.textbundle/text.md', 'Trip.textbundle/assets/a.png'])
    expect(await zip.file('Trip.textbundle/assets/a.png')?.async('array')).toEqual([1, 2])
    expect(writes()).toEqual([])
    answer = null
    await sent()
    expect(writes().map((one) => one.args.path)).toEqual(['/phone/spaces/Exports/Trip.textpack'])
  })
})
