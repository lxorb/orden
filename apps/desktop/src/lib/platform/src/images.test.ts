import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  fetchPicturesWith,
  heldPicture,
  holdPicture,
  imagePath,
  imageUrl,
  isKeptPicture,
  markPicture,
  onPicturesMoved,
  pictureBytes,
  pictureNote,
  picturesDrawn,
} from './images'

const NOTE = '/Notes/Work/Plan.md'
describe('where a picture a note points at lives', () => {
  test("is the space's own folder when the note climbs to it", () => {
    expect(imagePath('../assets/pic.png', NOTE)).toBe('/Notes/assets/pic.png')
    expect(imagePath('../../assets/pic.png', '/Notes/Work/2026/Q1.md')).toBe('/Notes/assets/pic.png')
  })
  test('is nothing for a picture the browser can already fetch', () => {
    expect(imagePath('https://example.com/pic.png', NOTE)).toBeNull()
    expect(imagePath('data:image/png;base64,AA', NOTE)).toBeNull()
  })
  test('is nothing for a note that has no home yet', () => {
    expect(imagePath('assets/pic.png', null)).toBeNull()
  })
  test('is from the top of the space when the path starts with a slash', () => {
    expect(imagePath('/assets/pic.png', NOTE, '', '/Notes')).toBe('/Notes/assets/pic.png')
    const source = '---\ntypora-root-url: /Notes/Work\n---\n'
    expect(imagePath('/assets/pic.png', NOTE, source, '/Notes')).toBe('/Notes/Work/assets/pic.png')
  })
  test('is re-based by typora-root-url, which is what makes a vault path work', () => {
    const source = '---\ntypora-root-url: /Notes\n---\n'
    expect(imagePath('/assets/pic.png', NOTE, source)).toBe('/Notes/assets/pic.png')
  })
})
test.each<[unknown, ...Parameters<typeof imagePath>]>([
  ['/Notes/Work/assets/pic.png', 'assets/pic.png', NOTE],
  ['/Notes/Read me/pic.png', 'Read%20me/pic.png', '/Notes/Read me.md'],
  ['/Notes/Read me/pic.png', 'Read me/pic.png', '/Notes/Read me.md'],
  ['/Notes/Work/100%/pic.png', '100%/pic.png', NOTE],
])('%j from %j', (expected, ...args) => {
  expect(imagePath(...args)).toBe(expected)
})
describe('a picture still on its way to the account', () => {
  const hash = 'ab'.repeat(32)
  test('is drawn from the bytes this device holds, by every address the account gives it', () => {
    const url = holdPicture(hash, new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }))
    expect(url.startsWith('blob:')).toBe(true)
    expect(imageUrl(`https://orden.so/i/${hash}.png`, NOTE)).toBe(url)
    expect(imageUrl(`/i/${hash}.png`, NOTE)).toBe(url)
    expect(heldPicture(`https://api.orden.so/i/${hash.toUpperCase()}.png`)).toBe(url)
    expect(holdPicture(hash, new Blob([]))).toBe(url)
    expect(imageUrl(`https://orden.so/i/${'cd'.repeat(32)}.png`, NOTE)).toBe(
      `https://orden.so/i/${'cd'.repeat(32)}.png`,
    )
  })
  test('carries a quiet note while it is owed and tells the editors each time that changes', () => {
    const url = holdPicture(hash, new Blob([new Uint8Array([1])]))
    let told = 0
    const stop = onPicturesMoved(() => told++)
    markPicture(hash, 'Not uploaded yet')
    markPicture(hash, 'Not uploaded yet')
    expect(pictureNote(url)).toBe('Not uploaded yet')
    markPicture(hash, null)
    expect(pictureNote(url)).toBeNull()
    expect(told).toBe(2)
    stop()
    markPicture(hash, 'again')
    expect(told).toBe(2)
  })
})
describe('a picture the account keeps, drawn for someone signed in', () => {
  afterEach(() => {
    fetchPicturesWith(null)
    vi.unstubAllGlobals()
  })
  const settled = () => new Promise((done) => setTimeout(done, 0))
  test('is fetched once with the sign-in, shown as nothing until it lands, then from the bytes', async () => {
    const hash = '1a'.repeat(32)
    const asked: string[] = []
    fetchPicturesWith(async (one) => {
      asked.push(one)
      return new Blob([new Uint8Array([7])], { type: 'image/png' })
    })
    const before = picturesDrawn()
    const pending = imageUrl(`https://orden.so/i/${hash}.png`, NOTE)
    expect(pending.startsWith('data:image/gif')).toBe(true)
    expect(imageUrl(`https://orden.so/i/${hash}.png`, NOTE)).toBe(pending)
    await settled()
    expect(asked).toEqual([hash])
    expect(picturesDrawn()).toBeGreaterThan(before)
    expect(imageUrl(`https://www.nibeditor.com/i/${hash}`, NOTE).startsWith('blob:')).toBe(true)
  })
  test('one the account refuses falls back to its address and is not asked for again at once', async () => {
    const hash = '2b'.repeat(32)
    let asked = 0
    fetchPicturesWith(async () => {
      asked++
      return null
    })
    imageUrl(`https://orden.so/i/${hash}.png`, NOTE)
    await settled()
    expect(imageUrl(`https://orden.so/i/${hash}.png`, NOTE)).toBe(`https://orden.so/i/${hash}.png`)
    await settled()
    expect(asked).toBe(1)
  })
  test('one refused to one sign-in is asked for at once with the next, though the refusal comes late', async () => {
    const hash = '6f'.repeat(32)
    const address = `https://orden.so/i/${hash}.png`
    let refuse = (_: null): void => undefined
    fetchPicturesWith(() => new Promise((done) => (refuse = done)))
    imageUrl(address, NOTE)
    fetchPicturesWith(async () => new Blob([new Uint8Array([7])], { type: 'image/png' }))
    refuse(null)
    await settled()
    expect(imageUrl(address, NOTE).startsWith('data:image/gif')).toBe(true)
    await settled()
    expect(imageUrl(address, NOTE).startsWith('blob:')).toBe(true)
  })
  test('one that was missed is asked for again by itself, never in two rows at once, until it is there', async () => {
    vi.useFakeTimers()
    const hash = '7a'.repeat(32)
    const src = `https://orden.so/i/${hash}.png`
    let asked = 0
    let there = false
    fetchPicturesWith(async () => {
      asked++
      return there ? new Blob([new Uint8Array([7])], { type: 'image/png' }) : null
    })
    const stop = onPicturesMoved(() => imageUrl(src, NOTE))
    try {
      imageUrl(src, NOTE)
      await vi.advanceTimersByTimeAsync(1_900)
      expect(asked).toBe(1)
      await vi.advanceTimersByTimeAsync(200)
      expect(asked).toBe(2)
      expect(imageUrl(src, NOTE)).toBe(src)
      for (let at = 0; at < 10; at++) {
        await pictureBytes(src)
        await vi.advanceTimersByTimeAsync(3_000)
      }
      asked = 0
      await vi.advanceTimersByTimeAsync(600_000)
      expect(asked).toBeLessThanOrEqual(20)
      there = true
      await vi.advanceTimersByTimeAsync(30_000)
      expect(imageUrl(src, NOTE).startsWith('blob:')).toBe(true)
    } finally {
      stop()
      vi.useRealTimers()
    }
  })
  test('is left to the browser while nobody is signed in', () => {
    const hash = '3c'.repeat(32)
    fetchPicturesWith(
      async () => new Blob([]),
      () => false,
    )
    expect(imageUrl(`https://orden.so/i/${hash}.png`, NOTE)).toBe(`https://orden.so/i/${hash}.png`)
  })
  test('hands its bytes to an export through the sign-in, not a bare fetch', async () => {
    const hash = '4d'.repeat(32)
    const bare = vi.fn(() => Promise.resolve(new Response('public', { status: 404 })))
    vi.stubGlobal('fetch', bare)
    fetchPicturesWith(async () => new Blob([new Uint8Array([1, 2])], { type: 'image/webp' }))
    const bytes = await pictureBytes(`https://orden.so/i/${hash}.webp`)
    expect(bytes?.type).toBe('image/webp')
    expect(bytes?.size).toBe(2)
    expect(bare).not.toHaveBeenCalled()
  })
  test('is told apart from pictures elsewhere on the web', () => {
    expect(isKeptPicture(`https://orden.so/i/${'5e'.repeat(32)}.png`)).toBe(true)
    expect(isKeptPicture(`https://example.com/i/${'5e'.repeat(32)}.png`)).toBe(false)
  })
})
describe('a picture the account keeps, in a build that asks its own origin', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.resetModules()
  })
  test('is fetched with the sign-in too, not read as a file beside the note', async () => {
    vi.stubEnv('VITE_ORDEN_API', '')
    vi.resetModules()
    const own = await import('./images')
    const hash = '3c'.repeat(32)
    const asked: string[] = []
    own.fetchPicturesWith(async (one) => {
      asked.push(one)
      return new Blob([new Uint8Array([7])], { type: 'image/webp' })
    })
    expect(own.isRemote(`/i/${hash}.webp`)).toBe(true)
    expect(own.imageUrl(`/i/${hash}.webp`).startsWith('data:image/gif')).toBe(true)
    await new Promise((done) => setTimeout(done, 0))
    expect(asked).toEqual([hash])
    expect(own.imageUrl(`/i/${hash}.webp`).startsWith('blob:')).toBe(true)
    expect(own.isRemote('assets/pic.png')).toBe(false)
  })
  test('is known by its whole address on this origin too, as a canvas card asks for it', async () => {
    const origin = 'http://127.0.0.1:8787'
    vi.stubEnv('VITE_ORDEN_API', '')
    vi.stubGlobal('location', { origin, href: `${origin}/` })
    vi.resetModules()
    const own = await import('./images')
    const hash = '4d'.repeat(32)
    const asked: string[] = []
    own.fetchPicturesWith(async (one) => {
      asked.push(one)
      return new Blob([new Uint8Array([7])], { type: 'image/png' })
    })
    expect(own.isKeptPicture(`${origin}/i/${hash}.png`)).toBe(true)
    expect(own.isKeptPicture(`https://elsewhere.example/i/${hash}.png`)).toBe(false)
    own.imageUrl(`${origin}/i/${hash}.png`)
    await new Promise((done) => setTimeout(done, 0))
    expect(asked).toEqual([hash])
    expect(own.imageUrl(`${origin}/i/${hash}.png`).startsWith('blob:')).toBe(true)
  })
})
