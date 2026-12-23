import { afterEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  phone: false,
  printed: [] as (string | Blob)[],
  read: [] as string[],
  revoked: [] as string[],
}))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  isDesktop: true,
  isNative: true,
  assetPath: (url: string) =>
    /^(asset:\/\/|https?:\/\/asset\.)localhost\//.test(url)
      ? decodeURIComponent(url.split('localhost/')[1] ?? '')
      : null,
  get isMobile() {
    return world.phone
  },
  invoke: (command: string, args?: { path?: string }) => {
    const path = args?.path ?? ''
    world.read.push(`${command} ${path}`)
    if (path.includes('missing')) return Promise.reject(new Error('gone'))
    if (command === 'read_file') return Promise.resolve(new TextEncoder().encode(path).buffer)
    if (command === 'read_asset') return Promise.resolve(`data:image/png;base64,${btoa(path)}`)
    return Promise.resolve(undefined)
  },
}))
vi.mock('./frame', async (importOriginal) => {
  const print = (html: string | Blob) => {
    world.printed.push(html)
    return Promise.resolve()
  }
  return { ...(await importOriginal<typeof import('./frame')>()), printInFrame: print, printOnPhone: print }
})
const { pageWith, printPlaced, printWithPictures, wholeSheet, withKeptPictures } = await import('./sheet')
const { fetchPicturesWith } = await import('../../platform/src/api')
const revoke = URL.revokeObjectURL.bind(URL)
URL.revokeObjectURL = (link: string) => {
  world.revoked.push(link)
  revoke(link)
}
const PAGE = '<p><img src="a.png" alt="a"></p><svg><image href="b.jpg"/></svg><img src="a.png">'
const resolve = (src: string) => Promise.resolve(`/space/${src}`)
function printedPage(): string {
  const page = world.printed[0]
  if (typeof page !== 'string') throw new Error('the page was not printed as words')
  return page
}
afterEach(() => {
  world.phone = false
  world.printed = []
  world.read = []
  world.revoked = []
})
describe('printing a page with pictures in a frame', () => {
  test('links every picture of the space instead of writing it into the page', async () => {
    await printWithPictures(PAGE, resolve)
    const page = printedPage()
    expect(page).not.toContain('data:image')
    expect(page.match(/src="blob:/g)).toHaveLength(2)
    expect(page).toMatch(/<image href="blob:/)
    expect(world.read.sort()).toEqual(['read_file /space/a.png', 'read_file /space/b.jpg'])
  })
  test('lets every link go once the print is done', async () => {
    await printWithPictures(PAGE, resolve)
    const links = new Set(printedPage().match(/blob:[^"]+/g))
    expect(links.size).toBe(2)
    expect(new Set(world.revoked)).toEqual(links)
  })
  test('links the pictures an export read, and lets them go too', async () => {
    await printPlaced(PAGE, [{ src: 'a.png', mime: 'image/png', bytes: new Uint8Array([1]) }])
    const links = new Set(printedPage().match(/blob:[^"]+/g))
    expect(links.size).toBe(1)
    expect(new Set(world.revoked)).toEqual(links)
  })
  test('keeps a picture that cannot be read where it was, and the others still print', async () => {
    await printWithPictures('<img src="missing.png"><img src="c.png">', resolve)
    const page = printedPage()
    expect(page).toContain('<img src="missing.png">')
    expect(page).toMatch(/<img src="blob:[^"]+">/)
  })
  test('leaves pictures on the network and already written in alone', async () => {
    const page = '<img src="https://x.test/a.png"><img src="data:image/png;base64,AA==">'
    await printWithPictures(page, resolve)
    expect(world.printed).toEqual([page])
    expect(world.read).toEqual([])
  })
  test('prints the page as it is when there is nothing to find pictures with', async () => {
    await printWithPictures(PAGE, undefined)
    expect(world.printed).toEqual([PAGE])
  })
})
test('printing a page with pictures on a phone hands over the page in pieces, never as one string', async () => {
  world.phone = true
  await printWithPictures(PAGE, resolve)
  const page = world.printed[0]
  expect(page).toBeInstanceOf(Blob)
  const text = await (page as Blob).text()
  expect(text).toBe(
    PAGE.replaceAll('a.png', `data:image/png;base64,${btoa('/space/a.png')}`).replace(
      'b.jpg',
      `data:image/png;base64,${btoa('/space/b.jpg')}`,
    ),
  )
})
describe('a page with pictures written whole, for a PDF file', () => {
  test('is pieces with each picture written in, never one string', async () => {
    const page = await wholeSheet(PAGE, resolve)
    expect(page).toBeInstanceOf(Blob)
    expect(await (page as Blob).text()).toContain(`<img src="data:image/png;base64,${btoa('/space/a.png')}" alt="a">`)
  })
  test('and printed, keeps no address of a picture its resolve refuses, for the page to load itself', async () => {
    const page =
      '<img src="asset://localhost/%2Fs%2FHome%2Fx.png"><img src="c.png"><img src="http://asset.localhost/y.png">'
    const work = (src: string) => Promise.resolve(src === 'c.png' ? '/space/c.png' : null)
    expect(await ((await wholeSheet(page, work)) as Blob).text()).toBe(
      `<img src=""><img src="data:image/png;base64,${btoa('/space/c.png')}"><img src="">`,
    )
    await printWithPictures(page, work)
    expect(printedPage()).toMatch(/^<img src=""><img src="blob:[^"]+"><img src="">$/)
  })
  test('is the page as it is when it holds no picture of the space', async () => {
    expect(await wholeSheet('<p>words</p>', resolve)).toBe('<p>words</p>')
  })
})
test('a page with its pictures, for an HTML file writes each picture in where it is placed', async () => {
  const page = pageWith('<img src="a.png"><img src="https://x.test/b.png"><img src="a.png">', [
    { src: 'a.png', mime: 'image/png', bytes: new Uint8Array([1]) },
  ])
  expect(await page.text()).toBe(
    '<img src="data:image/png;base64,AQ=="><img src="https://x.test/b.png"><img src="data:image/png;base64,AQ==">',
  )
})
describe('a picture the account keeps, on a page that leaves Orden', () => {
  const hash = '9f'.repeat(32)
  afterEach(() => fetchPicturesWith(null))
  test('is written in as its own bytes, fetched with the sign-in, never as its address', async () => {
    fetchPicturesWith(async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }))
    const page = `<img src="https://orden.so/i/${hash}.png"><svg><image href="https://orden.so/i/${hash}.png"/></svg>`
    const written = await withKeptPictures(page)
    expect(written).not.toContain('/i/')
    expect(written.match(/data:image\/png;base64,AQID/g)).toHaveLength(2)
  })
  test('goes into a PDF sheet the same way', async () => {
    fetchPicturesWith(async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }))
    const sheet = await wholeSheet(`<img src="https://orden.so/i/${hash}.png">`, resolve)
    const text = typeof sheet === 'string' ? sheet : await sheet.text()
    expect(text).toContain('data:image/png;base64,AQID')
  })
})
