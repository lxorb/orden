import { afterEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  phone: false,
  printed: [] as (string | Blob)[],
  read: [] as string[],
  revoked: [] as string[],
}))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  assetPath: (url: string) =>
    /^(asset:\/\/|https?:\/\/asset\.)localhost\//.test(url)
      ? decodeURIComponent(url.split('localhost/')[1] ?? '')
      : null,
  get isMobile() {
    return world.phone
  },
  fileBytes: (path: string) => {
    world.read.push(path)
    if (path.includes('missing')) return Promise.reject(new Error('gone'))
    return Promise.resolve(new TextEncoder().encode(path))
  },
}))
vi.mock('./frame', () => {
  const print = (html: string | Blob) => {
    world.printed.push(html)
    return Promise.resolve()
  }
  return { printInFrame: print, printOnPhone: print }
})
const { printSheet, sheetWith, wholeSheet } = await import('./sheet')
const { fetchPicturesWith } = await import('../../platform/src/api')
const revoke = URL.revokeObjectURL.bind(URL)
URL.revokeObjectURL = (link: string) => {
  world.revoked.push(link)
  revoke(link)
}
const PAGE = '<p><img src="a.png" alt="a"></p><svg><image href="b.jpg"/></svg><img src="a.png">'
const resolve = (src: string) => Promise.resolve(`/space/${src}`)
const printed = async (page: string, find = resolve as (src: string) => Promise<string | null>) =>
  printSheet(await sheetWith(page, find))
const written = async (page: string, ...how: [typeof resolve, ('kept' | 'space' | 'all')?]) =>
  (await wholeSheet(await sheetWith(page, ...how))).text()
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
    await printed(PAGE, resolve)
    const page = printedPage()
    expect(page).not.toContain('data:image')
    expect(page.match(/src="blob:/g)).toHaveLength(2)
    expect(page).toMatch(/<image href="blob:/)
    expect(world.read.sort()).toEqual(['/space/a.png', '/space/b.jpg'])
  })
  test('has no link to a file, which on paper would say where on this machine it was printed from', async () => {
    const kept = '<a href="#far">here</a> <a class="url" href="https://a.org">web</a> <a href="mailto:a@b.c">mail</a>'
    await printed(`<a class="x" href="Work/Other%20note.md" title="t"><em>a</em> note</a> ${kept}`, resolve)
    expect(printedPage()).toBe(`<em>a</em> note ${kept}`)
  })
  test('lets every link go once the print is done', async () => {
    await printed(PAGE, resolve)
    const links = new Set(printedPage().match(/blob:[^"]+/g))
    expect(links.size).toBe(2)
    expect(new Set(world.revoked)).toEqual(links)
  })
  test('keeps a picture that cannot be read where it was, and the others still print', async () => {
    await printed('<img src="missing.png"><img src="c.png">', resolve)
    const page = printedPage()
    expect(page).toContain('<img src="missing.png">')
    expect(page).toMatch(/<img src="blob:[^"]+">/)
  })
  test('leaves pictures on the network and already written in alone', async () => {
    const page = '<img src="https://x.test/a.png"><img src="data:image/png;base64,AA==">'
    await printed(page, resolve)
    expect(world.printed).toEqual([page])
    expect(world.read).toEqual([])
  })
})
test('printing a page with pictures on a phone hands over the page in pieces, never as one string', async () => {
  world.phone = true
  await printed(PAGE, resolve)
  const page = world.printed[0]
  expect(page).toBeInstanceOf(Blob)
  const text = await (page as Blob).text()
  expect(text).toBe(
    PAGE.replaceAll('a.png', `data:image/png;base64,${btoa('/space/a.png')}`).replace(
      'b.jpg',
      `data:image/jpeg;base64,${btoa('/space/b.jpg')}`,
    ),
  )
})
describe('a page with pictures written whole, for a PDF file', () => {
  test('has each picture written in', async () => {
    expect(await written(PAGE, resolve)).toContain(`<img src="data:image/png;base64,${btoa('/space/a.png')}" alt="a">`)
  })
  test('and printed, keeps no address of a picture its resolve refuses, for the page to load itself', async () => {
    const page =
      '<img src="asset://localhost/%2Fs%2FHome%2Fx.png"><img src="c.png"><img src="http://asset.localhost/y.png">'
    const work = (src: string) => Promise.resolve(src === 'c.png' ? '/space/c.png' : null)
    expect(await written(page, work as typeof resolve)).toBe(
      `<img src=""><img src="data:image/png;base64,${btoa('/space/c.png')}"><img src="">`,
    )
    await printed(page, work)
    expect(printedPage()).toMatch(/^<img src=""><img src="blob:[^"]+"><img src="">$/)
  })
  test('reads a file of the space where its resolve finds it, whatever the file is called', async () => {
    const name = `i/${'ab'.repeat(32)}.png`
    expect(await written(`<img src="${name}">`, resolve)).toContain(btoa(`/space/${name}`))
    expect(await written(`<img src="${name}">`, (() => Promise.resolve(null)) as unknown as typeof resolve)).toBe(
      '<img src="">',
    )
  })
  test('is the page as it is when it holds no picture of the space', async () => {
    expect(await written('<p>words</p>', resolve)).toBe('<p>words</p>')
  })
  test('takes a picture from the network in only when all are asked for, and never a type that would break the page', async () => {
    vi.stubGlobal('fetch', () =>
      Promise.resolve(new Response('ab', { headers: { 'content-type': 'image/png" onerror="x' } })),
    )
    const page = '<img src="a.png"><img src="https://x.test/b.png">'
    expect(await written(page, resolve)).toContain('src="https://x.test/b.png"')
    expect(await written(page, resolve, 'all')).toContain(`src="data:image/png;base64,${btoa('ab')}"`)
    vi.unstubAllGlobals()
  })
})
describe('a picture the account keeps, on a page that leaves Orden', () => {
  const hash = '9f'.repeat(32)
  afterEach(() => fetchPicturesWith(null))
  test('is written in as its own bytes, fetched with the sign-in, never as its address', async () => {
    fetchPicturesWith(async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }))
    const page = `<img src="https://orden.so/i/${hash}.png"><svg><image href="https://orden.so/i/${hash}.png"/></svg>`
    const out = await written(`${page}<img src="a.png">`, resolve, 'kept')
    expect(out).not.toContain('/i/')
    expect(out).toContain('src="a.png"')
    expect(out.match(/data:image\/png;base64,AQID/g)).toHaveLength(2)
  })
  test('goes into a PDF sheet the same way', async () => {
    fetchPicturesWith(async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }))
    const text = await written(`<img src="https://orden.so/i/${hash}.png">`, resolve)
    expect(text).toContain('data:image/png;base64,AQID')
  })
})
