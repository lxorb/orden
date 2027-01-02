import { afterEach, describe, expect, test, vi } from 'vitest'
import { toBase64 } from '../../platform/src/bytes'
import { mimeOf, readPictures, sourcesIn } from './pictures'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3])
describe('telling one kind of source from another', () => {
  test('reads the type off the extension, whatever its case', () => {
    expect(mimeOf('a.PNG')).toBe('image/png')
    expect(mimeOf('a.jpeg')).toBe('image/jpeg')
    expect(mimeOf('a.svg')).toBe('image/svg+xml')
    expect(mimeOf('a.png?v=2')).toBe('image/png')
  })
  test('falls back where the name says nothing', () => {
    expect(mimeOf('picture')).toBe('image/png')
  })
})
describe('the pictures a page names', () => {
  test('are every img src in it, once each, in order', () => {
    const html = '<img src="b.png"><p><img alt="x" src="a.png"></p><img src="b.png">'
    expect(sourcesIn(html)).toEqual(['b.png', 'a.png'])
  })
  test('leave out the ones already carried inline', () => {
    expect(sourcesIn('<img src="data:image/png;base64,AAA"><img src="a.png">')).toEqual(['a.png'])
  })
  test('include the remote ones, because a page that stands alone carries those too', () => {
    expect(sourcesIn('<img src="https://orden.so/a.png">')).toEqual(['https://orden.so/a.png'])
  })
})
describe('naming the pictures inside a package', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  const inline = (mime: string) => `data:${mime};base64,${toBase64(PNG)}`
  test('keeps the name a picture came with', async () => {
    const read = await readPictures([inline('image/png'), 'x'], 'all', () => Promise.resolve('x'))
    expect(read[0]?.name).toBe('picture.png')
  })
  test('gives two pictures of the same name one name each', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } })),
    )
    const read = await readPictures(['https://one.example.com/pic.png', 'https://two.example.com/pic.png'], 'all')
    expect(read.map((one) => one.name)).toEqual(['pic.png', 'pic 2.png'])
  })
  test('takes the type the server declared over the one the name suggests', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(new Response(PNG, { status: 200, headers: { 'content-type': 'image/jpeg' } })),
    )
    const read = await readPictures(['https://orden.so/odd.png'], 'all')
    expect(read[0]?.mime).toBe('image/jpeg')
  })
  test('leaves out a remote picture that cannot be fetched', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
    expect(await readPictures(['https://orden.so/a.png'], 'all')).toEqual([])
  })
  test('asks nobody for a picture that lies elsewhere, where only the space is carried', async () => {
    const asked = vi.fn(() => Promise.resolve(new Response(PNG)))
    vi.stubGlobal('fetch', asked)
    const nowhere = () => Promise.resolve(null)
    expect(await readPictures(['https://far.test/a.png', '//far.test/b.png'], 'space', nowhere)).toEqual([])
    expect(asked).not.toHaveBeenCalled()
  })
  test('leaves out one the server answered with an error page', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('nope', { status: 404 })))
    expect(await readPictures(['https://orden.so/a.png'], 'all')).toEqual([])
  })
  test('decodes the pictures a note already carries inline', async () => {
    const read = await readPictures([inline('image/jpeg')], 'all')
    expect(read).toHaveLength(1)
    expect(read[0]?.mime).toBe('image/jpeg')
    expect([...(read[0]?.bytes ?? [])]).toEqual([...PNG])
    expect(read[0]?.name).toBe('picture.jpg')
  })
  test('a name that encodes a separator stays one name', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } })),
    )
    const read = await readPictures(['https://evil.example.com/a%2F..%2F..%2Fevil.png'], 'all')
    expect(read[0]?.name).not.toContain('/')
    expect(read[0]?.name).not.toContain('..')
  })
  test('a name that is nothing but separators still gets one', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(new Response(PNG, { status: 200, headers: { 'content-type': 'image/png' } })),
    )
    const read = await readPictures(['https://evil.example.com/%2E%2E%2F'], 'all')
    expect(read[0]?.name).toBe('picture.png')
  })
  test('a declared type that is not a plain media type is not trusted', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(new Response(PNG, { status: 200, headers: { 'content-type': 'image/png" onerror="x' } })),
    )
    const read = await readPictures(['https://evil.example.com/a.png'], 'all')
    expect(read[0]?.mime).toBe('image/png')
  })
  test('a data URI cannot name a type that would break the file it goes into', async () => {
    const read = await readPictures([`data:image/png" onerror="x;base64,${toBase64(PNG)}`], 'all')
    expect(read[0]?.mime).toBe('image/png')
  })
  test('keeps the order it was asked in, minus what it could not read', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')))
    const read = await readPictures([inline('image/png'), 'https://orden.so/gone.png', inline('image/gif')], 'all')
    expect(read.map((one) => one.mime)).toEqual(['image/png', 'image/gif'])
  })
})
test('a damaged picture written into the note is left out and the others are carried', async () => {
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('not a picture')))
  const read = await readPictures(['data:image/png;base64,*', 'data:image/png;base64,aGk='], 'all')
  expect(read.map((one) => one.src)).toEqual(['data:image/png;base64,aGk='])
})
