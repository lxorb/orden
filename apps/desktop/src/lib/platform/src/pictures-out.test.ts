import { afterEach, describe, expect, test, vi } from 'vitest'

const disk = vi.hoisted(() => ({
  files: new Map<string, Uint8Array>(),
  calls: [] as string[],
}))
vi.mock('./tauri', async (original) => ({
  ...(await original<typeof import('./tauri')>()),
  invoke: (command: string, args: { path: string; bytes?: Uint8Array }) => {
    disk.calls.push(`${command} ${args.path}`)
    if (command === 'file_there') return Promise.resolve(disk.files.has(args.path))
    if (command === 'write_bytes' && args.bytes) disk.files.set(args.path, args.bytes)
    return Promise.resolve(undefined)
  },
}))
const { comingIn, goingOut, readIn, writtenOut } = await import('./pictures-out')
const { isPictureCopy } = await import('./space-paths')
const { fetchPicturesWith } = await import('./images')

const HASH = 'c3'.repeat(32)
const OTHER = '4e'.repeat(32)
const NOTE = '/Spaces/Trips/Lisbon.md'
const settled = () => new Promise((done) => setTimeout(done, 0))
afterEach(() => {
  fetchPicturesWith(null)
  disk.files.clear()
  disk.calls = []
})
describe('a note written into a folder other programs open', () => {
  const inner = `# Lisbon\n\n![tram](https://orden.so/i/${HASH}.png)\n\n<img src="https://orden.so/i/${OTHER}">\n`
  test('names its pictures as files beside it, and nothing of /i/ is left', () => {
    const out = writtenOut(inner)
    expect(out).toBe(`# Lisbon\n\n![tram](assets/${HASH}.png)\n\n<img src="assets/${OTHER}">\n`)
    expect(out).not.toContain('/i/')
  })
  test('comes back as the same pictures after another program rewrites the words around them', () => {
    const edited = writtenOut(inner).replace('# Lisbon', '# Lisbon, day two').concat('A new line.\n')
    const back = readIn(edited)
    expect(back).toBe(
      `# Lisbon, day two\n\n![tram](https://orden.so/i/${HASH}.png)\n\n<img src="https://orden.so/i/${OTHER}">\nA new line.\n`,
    )
    expect(readIn(writtenOut(back))).toBe(back)
  })
  test('takes old addresses of the account too, and leaves other pictures and attachments alone', () => {
    const mixed = `![](https://nibeditor.com/i/${HASH.toUpperCase()}.jpg) ![](https://example.com/i/${OTHER}.png) ![](assets/${HASH.slice(0, 16)}.png) ![](../assets/${OTHER}.png)`
    const out = writtenOut(mixed)
    expect(out).toContain(`![](assets/${HASH}.jpg)`)
    expect(out).toContain(`https://example.com/i/${OTHER}.png`)
    expect(readIn(out)).toBe(
      `![](https://orden.so/i/${HASH}.jpg) ![](https://example.com/i/${OTHER}.png) ![](assets/${HASH.slice(0, 16)}.png) ![](../assets/${OTHER}.png)`,
    )
  })
  test('writes each picture file once, fetched with the sign-in, and only where it is missing', async () => {
    const asked: string[] = []
    fetchPicturesWith(async (hash) => {
      asked.push(hash)
      return new Blob([new Uint8Array([9, 9])], { type: 'image/png' })
    })
    disk.files.set(`/Spaces/Trips/assets/${OTHER}`, new Uint8Array([1]))
    expect(goingOut(NOTE, inner)).toBe(writtenOut(inner))
    for (let turn = 0; turn < 5; turn++) await settled()
    expect(new Set(disk.files.keys())).toEqual(
      new Set([`/Spaces/Trips/assets/${HASH}.png`, `/Spaces/Trips/assets/${OTHER}`]),
    )
    expect(asked).toEqual([HASH])
    expect(isPictureCopy(`/Spaces/Trips/assets/${HASH}.png`)).toBe(true)
  })
  test('reading it back fills a picture another program deleted, and leaves other kinds of file as they are', async () => {
    fetchPicturesWith(async () => new Blob([new Uint8Array([5])], { type: 'image/png' }))
    expect(comingIn(NOTE, `![](assets/${OTHER}.png)\n`)).toBe(`![](https://orden.so/i/${OTHER}.png)\n`)
    for (let turn = 0; turn < 5; turn++) await settled()
    expect(disk.files.has(`/Spaces/Trips/assets/${OTHER}.png`)).toBe(true)
    expect(comingIn('/Spaces/Trips/style.css', `url(assets/${OTHER}.png)`)).toBe(`url(assets/${OTHER}.png)`)
    expect(goingOut('/Spaces/Trips/data.base', `https://orden.so/i/${HASH}.png`)).toBe(`https://orden.so/i/${HASH}.png`)
  })
})
