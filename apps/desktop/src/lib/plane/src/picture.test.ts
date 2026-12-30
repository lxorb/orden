// @vitest-environment jsdom
import { EVERYWHERE, HERE, type Into, pathOf } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  saved: [] as Blob[],
  printed: [] as string[],
  pages: [] as number[],
  desktop: false,
  target: null as string | null,
  written: [] as { path: string; bytes: number }[],
  offered: [] as string[],
}))
vi.mock('@tauri-apps/plugin-dialog', () => ({
  save: (asked: { defaultPath: string }) => {
    world.offered.push(asked.defaultPath)
    return Promise.resolve(world.target)
  },
}))
vi.mock('../../downloads/src/api', () => ({
  giveOut: (_name: string, blob: Blob) => {
    world.saved.push(blob)
    return Promise.resolve(true)
  },
}))
vi.mock('../../file-writes/src/api', () => ({
  writeBytes: (path: string, bytes: Uint8Array) => {
    world.written.push({ path, bytes: bytes.length })
    return Promise.resolve()
  },
}))
vi.mock('../../link-index/src/api', async () => {
  const { imageUrl } = await import('../../platform/src/api')
  return {
    notePicture: (src: string, from: Into, source: string) =>
      src.startsWith('/') ? `asset://localhost/${encodeURIComponent(src)}` : imageUrl(src, pathOf(from), source),
  }
})
vi.mock('../../files-out/src/frame', () => ({
  printInFrame: (html: string) => Promise.resolve(void world.printed.push(html)),
}))
vi.mock('../../modes/src/api', () => {
  const choices = {
    exportAppearance: 'light',
    setExportAppearance: (one: string) => (choices.exportAppearance = one),
  }
  return { choices }
})
const { choices } = await import('../../modes/src/api')
vi.mock('../../platform/src/api', () => ({
  get isDesktop() {
    return world.desktop
  },
  get isNative() {
    return world.desktop
  },
  shownIn: (_reach: unknown, url: string) => url,
  assetUrl: (path: string) => `asset://localhost/${encodeURIComponent(path)}`,
  assetPath: (url: string) =>
    url.startsWith('asset://localhost/') ? decodeURIComponent(url.slice('asset://localhost/'.length)) : null,
  invoke: (command: string, args?: { path?: string }) =>
    command === 'print_pdf' ? Promise.reject(new Error(`no ${args?.path ?? 'file'}`)) : Promise.resolve(null),
  fileBytes: (path: string) => Promise.resolve(new TextEncoder().encode(path)),
  reachedAt: (reach: (path: string) => boolean, path: string) => Promise.resolve(reach(path) ? path : null),
}))
vi.mock('../../pdf/src/api', () => ({
  paperPicture: (at: { file: string }, page: number) => {
    world.pages.push(page)
    if (at.file.includes('Home')) return Promise.resolve(`data:image/png;base64,SE9NRQ${page}A`)
    return Promise.resolve(at.file === 'Reading.pdf' ? `data:image/png;base64,UEFHRQ${page}A` : null)
  },
}))
const { readCanvas } = await import('@orden/markdown/canvas')
const { canvasSvg, exportCanvasPdf, exportCanvasPng, exportCanvasSvg, inlinedSvg, printCanvas } =
  await import('./picture')
const { busy } = await import('../../ui-kit/src/api')
const nowhere = { path: HERE as Into, root: null }
const HOSTILE = '<img src=x onerror="alert(1)">'
const plane = () =>
  readCanvas(
    JSON.stringify({
      nodes: [{ id: 'a', type: 'text', text: `Card ${HOSTILE}`, x: 0, y: 0, width: 200, height: 100 }],
      edges: [],
      orden: {
        shapes: [
          {
            id: 'b',
            shape: 'rect',
            text: `Shape ${HOSTILE}`,
            x: 300,
            y: 0,
            width: 200,
            height: 100,
          },
        ],
      },
    }),
  )
describe('a picture of somebody else’s plane', () => {
  test('shows the HTML in its cards and shapes as the characters it is made of', () => {
    const svg = canvasSvg(plane(), {}, nowhere)
    expect(svg).not.toContain('<img src=x')
    expect(svg).not.toContain('<img src="x"')
    expect(svg.match(/&lt;img src=x onerror=/g)).toHaveLength(2)
  })
  test('and the reader’s own plane keeps its markup', () => {
    const svg = canvasSvg(plane(), {}, { ...nowhere, trusted: true })
    expect(svg).toMatch(/<img src="?x"?/)
  })
  test('the file saved is the one the trust answer was asked of', async () => {
    world.saved = []
    await exportCanvasSvg(
      {
        canvas: plane(),
        palette: {},
        path: HERE,
        root: null,
        name: 'Board.canvas',
        trusted: false,
        reach: EVERYWHERE,
      },
      undefined,
    )
    expect(world.saved).toHaveLength(1)
    expect(await world.saved[0]?.text()).not.toMatch(/<im(g|age) [^>]*onerror/)
  })
  test('names a link card whose site is punycode as itself, the first time one is taken out', async () => {
    world.saved = []
    const canvas = readCanvas(
      JSON.stringify({
        nodes: [{ id: 'a', type: 'link', url: 'https://xn--mnchen-3ya.de/', x: 0, y: 0, width: 200, height: 100 }],
        edges: [],
      }),
    )
    const drawing = {
      canvas,
      palette: {},
      path: HERE as Into,
      root: null,
      name: 'B.canvas',
      trusted: false,
      reach: EVERYWHERE,
    }
    await exportCanvasSvg(drawing, undefined)
    expect(await world.saved[0]?.text()).toContain('<strong>münchen.de</strong>')
  })
})
describe('a picture of a plane taken out of the app on the desktop', () => {
  test('as a PNG, is written where the person chose, never left to the window to download', async () => {
    class Drawn {
      decoding = ''
      private loaded: (() => void) | null = null
      addEventListener(kind: string, heard: () => void) {
        if (kind === 'load') this.loaded = heard
      }
      set src(_: string) {
        this.loaded?.()
      }
    }
    vi.stubGlobal('Image', Drawn)
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: () => undefined,
      measureText: () => ({ width: 0 }),
    } as never)
    const blob = vi
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation((done) => done(new Blob(['a picture'], { type: 'image/png' })))
    const clicked = vi.spyOn(HTMLAnchorElement.prototype, 'click')
    world.desktop = true
    world.target = '/home/me/Pictures/Board.png'
    world.saved = []
    world.written = []
    try {
      const drawing = {
        canvas: plane(),
        palette: {},
        path: HERE as Into,
        root: null,
        name: 'Board.canvas',
        trusted: true,
        reach: EVERYWHERE,
      }
      world.offered = []
      await expect(exportCanvasPng(drawing, undefined)).resolves.toBe('/home/me/Pictures/Board.png')
      expect(world.written).toEqual([{ path: '/home/me/Pictures/Board.png', bytes: 9 }])
      await exportCanvasPng({ ...drawing, name: 'Plan.v2.canvas' }, undefined)
      await exportCanvasSvg({ ...drawing, name: 'Plan.v2.canvas' }, undefined)
      await exportCanvasPng({ ...drawing, name: '' }, undefined)
      expect(world.offered.map((one) => one.slice(one.lastIndexOf('/') + 1))).toEqual([
        'Board.png',
        'Plan.v2.png',
        'Plan.v2.svg',
        'Canvas.png',
      ])
      expect([world.saved, clicked.mock.calls]).toEqual([[], []])
    } finally {
      world.desktop = false
      world.target = null
      vi.unstubAllGlobals()
      context.mockRestore()
      blob.mockRestore()
      clicked.mockRestore()
    }
  })
})
describe('a picture of a plane with pictures on it, saved', () => {
  test('goes out in pieces with each picture written in where it sits', async () => {
    world.saved = []
    await exportCanvasSvg(
      {
        canvas: readCanvas(
          JSON.stringify({
            nodes: [
              {
                id: 'a',
                type: 'text',
                text: '<img src="pict">',
                x: 0,
                y: 0,
                width: 200,
                height: 100,
              },
            ],
            edges: [],
          }),
        ),
        palette: {},
        path: HERE,
        root: null,
        name: 'Board.canvas',
        trusted: true,
        reach: EVERYWHERE,
      },
      undefined,
    )
    const saved = world.saved[0]
    expect(saved?.type).toBe('image/svg+xml')
    expect(await saved?.text()).toContain(`<img src="data:image/png;base64,${btoa('pict')}"`)
  })
})
describe('the colours of a picture leaving the app', () => {
  const dark = { bg: '#0e1013', text: '#eeeeee', ink: '#ffffff' }
  const sheet = document.createElement('style')
  sheet.textContent = "[data-theme='light'] { --bg: #fafbfc; }"
  document.head.append(sheet)
  const drawing = () => ({
    canvas: readCanvas(JSON.stringify({ nodes: [], edges: [] })),
    palette: dark,
    path: HERE as Into,
    root: null,
    name: 'Plane.canvas',
    trusted: false,
    reach: EVERYWHERE,
  })
  const saved = async () => {
    await exportCanvasSvg(drawing(), undefined)
    return (await world.saved.at(-1)?.text()) ?? ''
  }
  test('are the ones Appearance chooses, whichever side the window is on', async () => {
    choices.setExportAppearance('light')
    const svg = await saved()
    expect(svg).toContain('fill="#fafbfc"')
    expect(svg).not.toContain('#0e1013')
  })
  test('are the window’s where Appearance says as the app is', async () => {
    choices.setExportAppearance('app')
    expect(await saved()).toContain('fill="#0e1013"')
  })
})
describe('a link that bows out past its cards', () => {
  const bowed = () =>
    readCanvas(
      JSON.stringify({
        nodes: [
          { id: 'a', type: 'text', text: 'A', x: 0, y: 0, width: 200, height: 100 },
          { id: 'b', type: 'text', text: 'B', x: 1000, y: 0, width: 200, height: 100 },
        ],
        edges: [{ id: 'e', fromNode: 'a', toNode: 'b', fromSide: 'top', toSide: 'top' }],
      }),
    )
  test('is inside the picture, all of it', () => {
    const svg = canvasSvg(bowed(), {}, nowhere)
    const [, , top] = /viewBox="(-?\d+) (-?\d+)/.exec(svg) ?? []
    const highest = Math.min(
      ...[...svg.matchAll(/<path d="M [^"]*"/g)].flatMap((path) =>
        [...path[0].matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((pair) => Number(pair[2])),
      ),
    )
    expect(Number(top)).toBeLessThan(-300)
    expect(highest).toBeGreaterThan(-600)
  })
  test('is inside what fitting the plane to the window frames', async () => {
    const { planeBox } = await import('./edits')
    const box = planeBox(bowed())
    expect(box?.y).toBeLessThan(-290)
    expect(box?.y).toBeGreaterThan(-310)
  })
})
describe('a card set as plain lines', () => {
  test('is the weight the card is on the plane, not the weight of a label', () => {
    const svg = canvasSvg(
      readCanvas(
        JSON.stringify({
          nodes: [{ id: 'a', type: 'text', text: 'hello', x: 0, y: 0, width: 200, height: 80 }],
          edges: [],
        }),
      ),
      {},
      { ...nowhere, plain: true },
    )
    expect(svg).toMatch(/<text[^>]*class="words"[^>]*>/)
    expect(svg).toContain('.words { font: 13px')
  })
})
describe('words styled on the plane, in a picture', () => {
  const svg = (nodes: object[], plain = false) =>
    canvasSvg(readCanvas(JSON.stringify({ nodes, edges: [] })), {}, { ...nowhere, plain })
  test('keep the size bare words are shown at', () => {
    const bare = { id: 'w', type: 'text', text: 'hi', x: 0, y: 0, width: 200, height: 80 }
    const file = { nodes: [bare], edges: [], orden: { version: 1, words: ['w'] } }
    const drawn = canvasSvg(readCanvas(JSON.stringify(file)), {}, nowhere)
    expect(drawn).toContain('font-size:16px;')
    for (const [, name = ''] of drawn.matchAll(/(?:font-family|padding)[^;]*var\((--[\w-]+)\)/g))
      expect(drawn).toContain(`${name}: `)
  })
  describe.each([
    ['one line', 'end', 1],
    ['six lines', 'a\nb\nc\nd\ne\nend', 6],
    ['four blank lines', 'One\n\n\n\n\nend', 6],
    ['six blank lines', 'One\n\n\n\n\n\n\nend', 8],
    ['lists', `${'Head\n\n- one\n\n'.repeat(5)}end`, 21],
    ['a list with blank lines in it', '- one\n\n- two\n\nend', 5],
    ['headings', '# One\n\nTwo\n\n## Three\n\nend', 7],
    ['long lines', `${'little '.repeat(27)}end`, 7],
    ['Chinese', `${'长'.repeat(28)}\nend`, 3],
  ])('with %s', (_what, text, lines) => {
    test.each([20, 40, 60, 400])('stand and are seen the same from a box %i high', (height) => {
      const node = { id: 'w', type: 'text', text, x: 0, y: 0, width: 240, height }
      const file = { nodes: [node], edges: [], orden: { version: 1, words: ['w'] } }
      const drawn = canvasSvg(readCanvas(JSON.stringify(file)), {}, { ...nowhere, plain: true })
      const last = /y="([\d.]+)">[^<]*end</.exec(drawn)?.[1]
      expect(Number(last)).toBeCloseTo(23 + (lines - 1) * 24.8)
      const tall = Math.max(height, Math.ceil(lines * 24.8) + 10)
      expect(drawn).toContain(`viewBox="-32 -32 304 ${String(tall + 64)}"`)
    })
  })
  test('keep a card’s alignment as plain lines and as markup', () => {
    const card = { id: 'c', type: 'text', text: 'hello', x: 0, y: 0, width: 200, height: 80 }
    const file = { nodes: [card], edges: [], orden: { version: 1, align: { c: 'center' } } }
    const canvas = readCanvas(JSON.stringify(file))
    expect(canvasSvg(canvas, {}, { ...nowhere, plain: true })).toContain('text-anchor="middle"')
    expect(canvasSvg(canvas, {}, nowhere)).toContain('text-align:center;')
    expect(svg([card], true)).not.toContain('text-anchor')
  })
})
describe('a picture with its pictures inlined', () => {
  const inFoo = (body: string) => `<foreignObject><div>${body}</div></foreignObject>`
  const mine = { path: '/s/Work/Board.canvas', reach: EVERYWHERE }
  test('leaves the words `src="q"` in a card’s code as they are', async () => {
    const words = '<code>src="q" and href="r"</code>'
    expect(await inlinedSvg(`<svg>${inFoo(words)}</svg>`, mine)).toContain(words)
  })
  test('both in one drawing, and a link in a card keeps its `href`', async () => {
    const svg = await inlinedSvg(
      `<svg><image href="a.png"/>${inFoo('<a href="b.md">b</a><img src="c.png"/>')}</svg>`,
      mine,
    )
    expect(svg).toContain(`<image href="data:image/png;base64,${btoa('a.png')}"/>`)
    expect(svg).toContain('<a href="b.md">b</a>')
    expect(svg).toContain(`<img src="data:image/png;base64,${btoa('c.png')}"/>`)
  })
  test('leaves alone a picture that is already an address on the network', async () => {
    const svg = `<svg><image href="https://x.test/a.png"/></svg>`
    expect(await inlinedSvg(svg, mine)).toBe(svg)
  })
})
describe('the sheet a plane of one’s own is printed on', () => {
  const printed = async (text: string) => {
    world.printed = []
    await printCanvas({
      canvas: readCanvas(
        JSON.stringify({
          nodes: [{ id: 'a', type: 'text', text, x: 0, y: 0, width: 200, height: 100 }],
          edges: [],
        }),
      ),
      palette: {},
      path: HERE,
      root: null,
      name: 'Board.canvas',
      trusted: true,
      reach: EVERYWHERE,
    })
    return world.printed[0] ?? ''
  }
  test('forbids every script before anything on it is read', async () => {
    const page = await printed('Card')
    const head = page.slice(0, page.indexOf('<body>'))
    expect(head).toMatch(/<meta http-equiv="Content-Security-Policy" content="[^"]*script-src 'none'/)
    expect(page.indexOf('Content-Security-Policy')).toBeLessThan(page.indexOf('<title>'))
  })
  test('lets a picture too big to inline still load from the app’s own address', async () => {
    const page = await printed('Card')
    expect(page).toMatch(/img-src [^;"]*asset: http:\/\/asset\.localhost/)
  })
  test('holds a page in a frame as the card it is on screen, and no frame', async () => {
    const page = await printed('<iframe src="https://x.test/page"></iframe>')
    const dom = new DOMParser().parseFromString(page, 'text/html')
    expect(dom.querySelector('iframe')).toBeNull()
    expect(dom.querySelector('[data-frame]')?.getAttribute('data-frame')).toBe('https://x.test/page')
    expect(page).not.toContain('frame-src')
  })
  test('hands a picture of the space to the printer by its place, not written into the sheet', async () => {
    const page = await printed('<img src="pict" alt="p">')
    expect(page).toMatch(/<img src="blob:[^"]+" alt="p"/)
    expect(page).not.toContain('data:image')
  })
  test('keeps markup of one’s own, handlers under that policy', async () => {
    const page = await printed('<u>mine</u> <img src="x.png" onerror="alert(1)">')
    expect(page).toContain('<u')
  })
  test.each([
    ['a target', '<a href="javascript:alert(1)">go</a>'],
    ['a spelled-out target', '<a href="jav&#x61;script:alert(1)">go</a>'],
    ['a markdown link', '[go](javascript:alert(1))'],
    ['a script', '<script>alert(1)</script>'],
    ['a frame', '<iframe srcdoc="<script>alert(1)</script>"></iframe>'],
    ['a refresh', '<meta http-equiv="refresh" content="0;url=https://x.test">'],
  ])('holds no live %s', async (_what, text) => {
    const page = await printed(text)
    const dom = new DOMParser().parseFromString(page, 'text/html')
    expect(dom.querySelector('body script, body iframe[srcdoc], body meta')).toBeNull()
    for (const link of dom.querySelectorAll('a')) {
      expect(link.getAttribute('href') ?? '').not.toMatch(/script:/i)
    }
  })
})
describe('a PDF lying on a plane, taken out of the app', () => {
  const drawing = (file: string, ...subpaths: string[]) => ({
    canvas: readCanvas(
      JSON.stringify({
        nodes: (subpaths.length ? subpaths : ['']).map((subpath, at) => ({
          id: `p${String(at)}`,
          type: 'file',
          file,
          ...(subpath ? { subpath } : {}),
          x: at * 300,
          y: 0,
          width: 240,
          height: 320,
        })),
        edges: [],
      }),
    ),
    palette: {},
    path: '/s/Board.canvas',
    root: '/s',
    name: 'Board.canvas',
    trusted: true,
    reach: EVERYWHERE,
  })
  test('is drawn as its first page in the picture saved', async () => {
    world.saved = []
    await exportCanvasSvg(drawing('Reading.pdf'), undefined)
    const saved = (await world.saved[0]?.text()) ?? ''
    expect(saved).toMatch(/<image [^>]*href="data:image\/png;base64,UEFHRQ1A"/)
    expect(saved).not.toContain('>Reading.pdf<')
  })
  test('is drawn as the page it names, each card as its own', async () => {
    world.saved = []
    world.pages = []
    await exportCanvasSvg(drawing('Reading.pdf', '#page=3', '', '#page=3'), undefined)
    const saved = (await world.saved[0]?.text()) ?? ''
    expect([...world.pages].sort((a, b) => a - b)).toEqual([1, 3])
    expect(saved.match(/base64,UEFHRQ3A"/g)).toHaveLength(2)
    expect(saved.match(/base64,UEFHRQ1A"/g)).toHaveLength(1)
  })
  test.each([
    ['printed', printCanvas],
    ['made into a PDF', exportCanvasPdf],
  ])('is drawn as its first page when %s, linked and not written in', async (_how, out) => {
    world.printed = []
    await out(drawing('Reading.pdf'), undefined)
    const page = world.printed[0] ?? ''
    expect(page).toMatch(/<image [^>]*href="blob:[^"]+"/)
    expect(page).not.toContain('UEFHRQ')
  })
  test('that cannot be read still says its name', async () => {
    world.saved = []
    await exportCanvasSvg(drawing('Gone.pdf'), undefined)
    const saved = (await world.saved[0]?.text()) ?? ''
    expect(saved).toContain('Gone.pdf')
    expect(saved).not.toContain('<image')
  })
})
describe('a plane saved with the answer to its dialog', () => {
  test('hands that answer to the dialog, as an SVG and as a PDF, and never prints in front of the reader', async () => {
    const answer = vi.fn(() => Promise.resolve(null))
    const drawing = {
      canvas: readCanvas(JSON.stringify({ nodes: [], edges: [] })),
      palette: {},
      path: HERE as Into,
      root: null,
      name: 'Plane.canvas',
      trusted: false,
      reach: EVERYWHERE,
    }
    world.printed = []
    world.desktop = true
    try {
      await exportCanvasSvg(drawing, answer)
      await exportCanvasPdf(drawing, answer)
    } finally {
      world.desktop = false
    }
    expect(answer.mock.calls).toEqual([[true], [true]])
    expect(world.printed).toEqual([])
    await expect(exportCanvasPdf(drawing, answer)).rejects.toThrow()
    expect(world.printed).toEqual([])
  })
})
describe('a plane PDF that cannot be written where it was meant to go', () => {
  test('goes to the print dialog for the reader, saying why, and fails for an answer without a word of printing', async () => {
    const drawing = {
      canvas: readCanvas(JSON.stringify({ nodes: [], edges: [] })),
      palette: {},
      path: HERE as Into,
      root: null,
      name: 'Plane.canvas',
      trusted: false,
      reach: EVERYWHERE,
    }
    world.desktop = true
    world.target = '/out/Plane.pdf'
    world.printed = []
    try {
      await exportCanvasPdf(drawing, undefined)
      expect(busy.trouble).toBe('The file could not be written, so it goes to the print dialog')
      expect(world.printed).toHaveLength(1)
      busy.troubles.only()
      world.printed = []
      await expect(exportCanvasPdf(drawing, () => Promise.resolve('/out/Plane.pdf'))).rejects.toThrow(
        'could not be written',
      )
      expect(busy.trouble).toBeNull()
      expect(world.printed).toEqual([])
    } finally {
      world.desktop = false
      world.target = null
      busy.troubles.only()
    }
  })
})
describe('a plane drawn for a reach', () => {
  const board = () =>
    readCanvas(
      JSON.stringify({
        nodes: [
          { id: 'a', type: 'text', text: '![](/s/Home/a.png)', x: 0, y: 0, width: 200, height: 100 },
          { id: 'b', type: 'text', text: '<img src="/s/Home/b.png">', x: 0, y: 200, width: 200, height: 100 },
          { id: 'c', type: 'file', file: '../Home/c.png', x: 300, y: 0, width: 200, height: 100 },
          { id: 'd', type: 'file', file: 'd.png', x: 300, y: 200, width: 200, height: 100 },
        ],
        edges: [],
      }),
    )
  const saved = async (reach: (path: string) => boolean) => {
    world.saved = []
    const drawing = { canvas: board(), palette: {}, path: '/s/Work/Board.canvas', root: '/s/Work' }
    await exportCanvasSvg({ ...drawing, name: 'Board.canvas', trusted: true, reach }, undefined)
    const text = (await world.saved[0]?.text()) ?? ''
    return ['/s/Home/a.png', '/s/Home/b.png', '/s/Home/c.png', '/s/Work/d.png'].filter((one) =>
      text.includes(`base64,${btoa(one)}`),
    )
  }
  test('carries no picture outside the reach, named in a card or placed as a file climbing out of its space', async () => {
    expect(await saved((path) => path.startsWith('/s/Work/'))).toEqual(['/s/Work/d.png'])
    expect(await saved(() => true)).toEqual(['/s/Home/a.png', '/s/Home/b.png', '/s/Home/c.png', '/s/Work/d.png'])
  })
  test('carries no page of a PDF outside the reach, placed by its whole path or climbing out of its space', async () => {
    const papers = readCanvas(
      JSON.stringify({
        nodes: [
          { id: 'e', type: 'file', file: '/s/Home/Secret.pdf', x: 0, y: 0, width: 200, height: 100 },
          { id: 'f', type: 'file', file: '../Home/x.pdf', x: 0, y: 200, width: 200, height: 100 },
        ],
        edges: [],
      }),
    )
    const pages = async (reach: (path: string) => boolean) => {
      world.saved = []
      const drawing = {
        canvas: papers,
        palette: {},
        path: '/s/Work/Board.canvas',
        root: '/s/Work',
        name: 'Board.canvas',
      }
      await exportCanvasSvg({ ...drawing, trusted: true, reach }, undefined)
      return ((await world.saved[0]?.text()) ?? '').match(/SE9NRQ/g)?.length ?? 0
    }
    expect(await pages((path) => path.startsWith('/s/Work/'))).toBe(0)
    expect(await pages(() => true)).toBe(2)
  })
  test('made into a PDF for a reach, loads nothing it has not written in: no address in its styles, and a policy that allows none', async () => {
    const card = `<div style="background:url('asset://localhost/${encodeURIComponent('/s/Home/x.png')}')">a</div>`
    const canvas = readCanvas(
      JSON.stringify({
        nodes: [{ id: 'g', type: 'text', text: card, x: 0, y: 0, width: 200, height: 100 }],
        edges: [],
      }),
    )
    const printed = async (reach: (path: string) => boolean) => {
      world.printed = []
      const drawing = { canvas, palette: {}, path: '/s/Work/Board.canvas', root: '/s/Work', name: 'Board.canvas' }
      await exportCanvasPdf({ ...drawing, trusted: true, reach }, undefined)
      const html = world.printed[0] ?? ''
      const policy = /Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1] ?? ''
      return [html.includes('Home'), /img-src[^;]*(\*|http|asset)/.test(policy)]
    }
    expect(await printed((path) => path.startsWith('/s/Work/'))).toEqual([false, false])
    expect(await printed(EVERYWHERE)).toEqual([true, true])
  })
  test('leaves no address of a picture outside the reach in a page of pages, for the page to load itself', async () => {
    const svg = `<svg><image href="asset://localhost/${encodeURIComponent('/s/Work/../Home/x.png')}"/></svg>`
    const read = { path: '/s/Work/Board.canvas', reach: (path: string) => path.startsWith('/s/Work/') }
    expect(await inlinedSvg(svg, read)).toBe('<svg><image href=""/></svg>')
  })
})
