import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const { NoteDoc, Tab } = await import('../../documents/src/api')
const { MOST_OF_A_PAGE, PagesStore, PEEK, READING } = await import('./store.svelte')
const { movedBy } = await import('../../plane/src/api')
const { viewport } = await import('../../ui-kit/src/api')
const { added, blankPages, GUTTER, pageAt, pagesOf, reshaped } = await import('@orden/markdown/pages')
const { readCanvas, writeCanvas } = await import('@orden/markdown/canvas')
const { stamped } = await import('@orden/markdown/canvas-stamp')
const A4 = { width: 794, height: 1123 }
function opened(text = blankPages(), path = '/space/Lecture.pages', pane = { width: 1180, height: 722 }) {
  const note = new NoteDoc({ kind: 'pages', path, name: 'Lecture.pages', text, dirty: false }, () => undefined)
  const store = new PagesStore(new Tab(note, 'pane'))
  store.measured(pane.width, pane.height)
  if (!store.framed) store.open(false)
  return { store, note }
}
function ofPages(count: number, path?: string) {
  const held = opened(blankPages(), path)
  for (let at = 1; at < count; at++) held.store.addPage()
  return held
}
const belowPaper = (store: InstanceType<typeof PagesStore>) =>
  store.top + store.pane.height / store.camera.scale - store.tall
beforeEach(() => {
  localStorage.clear()
})
describe('a notebook', () => {
  test('lays its column out with a gutter between the sheets', () => {
    const { store } = ofPages(3)
    const [first, second, third] = store.pages
    expect(first?.y).toBe(0)
    expect(second?.y).toBe(A4.height + GUTTER)
    expect(third?.y).toBe(2 * (A4.height + GUTTER))
    expect(store.tall).toBe(3 * A4.height + 2 * GUTTER)
  })
})
describe('a page added', () => {
  test('takes the size and the ruling of the one it follows', () => {
    const { store } = opened(blankPages('letter'))
    store.addPage()
    const [first, second] = store.pages
    expect(second?.paper).toBe(first?.paper)
    expect(second?.pattern).toBe(first?.pattern)
  })
  test('joins the pages another program added just before and just after, unheard of by this view', () => {
    const { store, note } = opened()
    const theirs = () => note.replace(writeCanvas(added(readCanvas(note.text), null).canvas))
    theirs()
    expect(store.addPage()).toBe(3)
    theirs()
    store.part()
    expect(pagesOf(readCanvas(note.text))).toHaveLength(4)
  })
  test('is taken back from under nothing somebody else wrote meanwhile (lxorb/orden-issues#2828)', () => {
    const wrote = (ids: string[]) => {
      const { store, note } = ofPages(3)
      const last = store.pages[2]!.id
      store.addPage(store.pages[0]!.id)
      const made = store.pages[1]!.id
      store.part()
      const theirs = readCanvas(note.text)
      const ink = ids.map((id) => {
        const page = theirs.nodes.find((one) => one.id === (id === 'made' ? made : last))!
        const point = { x: page.x + 50, y: page.y + 90, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 }
        return { id, tool: 'pen' as const, color: '#000000', size: 2, points: [point, { ...point, t: 8 }] }
      })
      note.replace(writeCanvas(stamped(theirs, { ...theirs, ink }, Date.now() + 1000)))
      store.plane.follow()
      store.undo()
      const under = store.canvas.ink.map((one) => pageAt(store.pages, one.points[0]!)?.id)
      return { pages: store.pages.length, under, last, made }
    }
    const below = wrote(['below'])
    expect([below.pages, below.under]).toEqual([3, [below.last]])
    const both = wrote(['made', 'below'])
    expect([both.pages, both.under]).toEqual([4, [both.made, both.last]])
  })
  test('is taken back also when somebody else gave it lines and wrote nothing on it', () => {
    const { store, note } = opened()
    store.addPage()
    const made = store.pages[1]!.id
    store.part()
    const theirs = readCanvas(note.text)
    note.replace(writeCanvas(stamped(theirs, reshaped(theirs, made, { pattern: 'grid' }), Date.now() + 1000)))
    store.plane.follow()
    store.undo()
    expect(store.pages.length).toBe(1)
  })
  test('is taken back whole by one undo, and put back by redo', () => {
    const { store } = opened()
    store.addPage()
    store.undo()
    expect(store.pages.length).toBe(1)
    store.redo()
    expect(store.pages.length).toBe(2)
  })
  test('and is refused outright in a space somebody shared to read', () => {
    const { store } = opened()
    store.plane.readOnly = true
    expect(store.addPage()).toBe(0)
    expect(store.pages.length).toBe(1)
  })
})
describe('where the next sheet would go', () => {
  test('is the box the page that is added lands in', () => {
    const { store } = ofPages(2)
    const slot = store.slot
    if (!slot) throw new Error('no slot')
    expect(store.addPage()).toBe(3)
    const made = store.pages[2]
    expect({ x: made?.x, y: made?.y, width: made?.width, height: made?.height }).toEqual(slot)
  })
  test('is nothing at all in a note nobody may write in', () => {
    const { store } = opened()
    store.plane.readOnly = true
    expect(store.slot).toBeNull()
  })
})
describe('the view held to the column', () => {
  test('cannot be scrolled off the top', () => {
    const { store } = ofPages(3)
    store.camera = store.held({ ...store.camera, y: -10_000 })
    expect(store.top).toBeGreaterThan(-40)
    expect(store.top).toBeLessThan(0)
  })
  test('reaches a band past the last page, for the sheet that is not there yet', () => {
    const { store } = ofPages(3)
    store.camera = store.held({ ...store.camera, y: 10_000 })
    const below = belowPaper(store)
    expect(below).toBeCloseTo(GUTTER + PEEK / store.camera.scale, 6)
    expect(store.room.at.top + store.pane.height).toBeCloseTo(store.room.height, 6)
  })
  test('and stops at the paper in a note nobody may write in', () => {
    const { store } = ofPages(3)
    store.plane.readOnly = true
    store.camera = store.held({ ...store.camera, y: 10_000 })
    expect(belowPaper(store)).toBeLessThan(GUTTER)
  })
  test.each([0.2, 1])('and goes on to the end of a text that runs past the paper, at a zoom of %s', (zoom) => {
    const { store } = ofPages(1)
    store.zoomTo(zoom)
    store.place({ id: 'words', type: 'text', x: 0, y: 1000, width: 200, height: 1200, text: 'a', bare: true })
    store.camera = store.held({ ...store.camera, y: 10_000 })
    expect(store.top + store.pane.height / zoom).toBeGreaterThanOrEqual(2200)
  })
  test('sits sideways on nought while the paper is wider than the pane', () => {
    const { store } = ofPages(2)
    store.camera = store.held({ ...store.camera, x: 400 })
    expect(store.camera.x).toBeCloseTo(0, 6)
  })
})
describe('the zoom a notebook opens at', () => {
  const at = (width: number, height: number) =>
    opened(blankPages(), `/space/At ${String(width)}.pages`, { width, height }).store
  test('on a laptop, the page as wide as most of it in sight allows', () => {
    expect(at(1440, 800).camera.scale).toBeCloseTo((800 - 56) / (MOST_OF_A_PAGE * A4.height), 6)
  })
  test('on a wide monitor, no larger than reading size, the page centred with room either side', () => {
    const store = at(2560, 1400)
    expect(store.camera.scale).toBe(READING)
    expect(A4.width * store.camera.scale).toBeLessThan(1000)
    expect(store.camera.x).toBe(0)
  })
  test('on a tall portrait pane, the width of the pane', () => {
    expect(at(900, 1500).camera.scale).toBeCloseTo((900 - 56) / A4.width, 6)
  })
  test('on a phone, the width of the screen', () => {
    viewport.device = 'phone'
    try {
      expect(at(390, 800).camera.scale).toBeCloseTo((390 - 56) / A4.width, 6)
      expect(at(844, 390).camera.scale).toBeCloseTo((844 - 56) / A4.width, 6)
    } finally {
      viewport.device = 'desktop'
    }
  })
})
describe('the two fits and the zoom in between', () => {
  test('fitting the width puts the widest page across the pane', () => {
    const { store } = ofPages(2)
    store.zoomTo(1)
    store.fitAgain()
    expect(store.camera.scale).toBeCloseTo((1180 - 56) / A4.width, 6)
  })
  test('fitting the page puts the whole of it in the pane', () => {
    const { store } = ofPages(2)
    store.fitPage()
    expect(store.camera.scale).toBeCloseTo((722 - 56) / A4.height, 6)
  })
  test('zooms in far past a canvas, to 3200%, and no further', () => {
    const { store } = ofPages(2)
    for (let step = 0; step < 40; step++) store.zoomBy(1.2)
    expect(store.camera.scale).toBe(32)
    store.camera = { ...store.camera, scale: 100 }
    expect(store.camera.scale).toBe(32)
  })
  test('a zoom the reader chose survives the app being started again', () => {
    const first = ofPages(2, '/space/Kept.pages')
    first.store.zoomTo(1)
    first.store.part()
    const again = opened(first.note.text, '/space/Kept.pages')
    expect(again.store.camera.scale).toBe(1)
    again.store.measured(900, 700)
    expect(again.store.camera.scale).toBe(1)
  })
  test('and survives another tab and back, the surface made again on the same tab', () => {
    const first = ofPages(2, '/space/Switched.pages')
    first.store.zoomTo(1.6)
    const tab = (first.store as unknown as { tab: InstanceType<typeof Tab> }).tab
    const back = new PagesStore(tab)
    back.measured(1180, 722)
    back.measured(1000, 722)
    expect(back.camera.scale).toBe(1.6)
  })
  test('while a fitted one comes back fitted, and fits the new pane', () => {
    const first = ofPages(2, '/space/Fitted.pages')
    first.store.turnTo(2)
    first.store.part()
    const again = opened(first.note.text, '/space/Fitted.pages')
    again.store.measured(800, 722)
    expect(again.store.camera.scale).toBeCloseTo((800 - 56) / A4.width, 6)
  })
})
describe('a pane that changes', () => {
  const SIZES = [
    [800, 500],
    [1900, 1000],
    [0, 0],
    [1000, 400],
    [1180, 722],
  ] as const
  const topOf = (store: InstanceType<typeof PagesStore>, number: number) =>
    ((store.pages[number - 1]?.y ?? 0) - store.top) * store.camera.scale
  test.each([null, 0.8])('keeps the page read at the top, with a zoom of %s chosen', (chosen) => {
    const { store } = ofPages(3)
    if (chosen) store.zoomTo(chosen)
    for (const number of [1, 2]) {
      store.turnTo(number)
      for (const [width, height] of SIZES) {
        store.measured(width, height)
        expect(topOf(store, number)).toBeCloseTo(28, 6)
        expect(store.camera.scale).toBe(chosen ?? store.opening)
      }
    }
  })
  test('keeps it after a restart in another window too', () => {
    const first = ofPages(3, '/space/Again.pages')
    first.store.turnTo(2)
    first.store.part()
    const again = opened(first.note.text, '/space/Again.pages', { width: 900, height: 400 })
    expect(topOf(again.store, 2)).toBeCloseTo(28, 6)
  })
  test('is centred again when a wider pane has room for a page that was moved aside', () => {
    const { store } = ofPages(2)
    store.zoomTo(1)
    store.measured(500, 722)
    store.camera = store.held({ ...store.camera, x: 1000 })
    expect(store.camera.x).toBeGreaterThan(100)
    store.measured(1180, 722)
    expect(store.camera.x).toBe(0)
  })
  test.each([0.2, 0.8, 2.5])('no edge of a page is out of reach behind the pen bar, at a zoom of %s', (zoom) => {
    const { store } = ofPages(2)
    const thick = 60
    store.zoomTo(zoom)
    const gaps = {
      top: () => (0 - store.top) * zoom,
      bottom: () => belowPaper(store) * zoom,
      left: () => (-A4.width / 2 - store.camera.x) * zoom + store.pane.width / 2,
      right: () => (store.camera.x - A4.width / 2) * zoom + store.pane.width / 2,
    }
    const far = { top: { y: -1e6 }, bottom: { y: 1e6 }, left: { x: -1e6 }, right: { x: 1e6 } }
    for (const dock of ['top', 'bottom', 'left', 'right'] as const) {
      store.besideBar({ dock, thick })
      store.camera = store.held({ ...store.camera, ...far[dock] })
      expect(gaps[dock](), dock).toBeGreaterThanOrEqual(thick)
    }
  })
  test('a found word stands clear of the find panel and the pen bar, also once the keyboard comes', () => {
    const { store } = ofPages(2)
    store.measured(390, 700)
    store.besideBar({ dock: 'bottom', thick: 60 })
    store.underFind(130)
    const place = (y: number) => (y - store.top) * store.camera.scale
    for (const y of [0, 500, store.tall - 12]) {
      const box = { x: 0, y, width: 60, height: 12 }
      store.show(box)
      expect(place(y)).toBeGreaterThanOrEqual(130)
      expect(place(y + 12)).toBeLessThanOrEqual(640)
      const { camera } = store
      store.show(box)
      expect(store.camera).toEqual(camera)
    }
    viewport.typing = true
    try {
      store.measured(390, 380)
    } finally {
      viewport.typing = false
    }
    expect(store.seesFound).toBe(true)
  })
  test('a hit is put in the middle of what is free, one in sight moves nothing, and a view moved away is left', () => {
    const { store } = ofPages(2)
    store.measured(390, 700)
    store.besideBar({ dock: 'bottom', thick: 60 })
    store.underFind(130)
    store.show({ x: 0, y: 1500, width: 60, height: 12 })
    const { scale } = store.camera
    expect((1506 - store.top) * scale).toBeCloseTo((130 + 640) / 2)
    const { camera } = store
    store.show({ x: 0, y: 1400, width: 60, height: 12 })
    expect(store.camera).toBe(camera)
    store.pan(0, 200)
    expect(store.seesFound).toBe(true)
    viewport.typing = true
    try {
      store.measured(390, 380)
    } finally {
      viewport.typing = false
    }
    expect(store.seesFound).toBe(false)
  })
  test('leaves the zoom alone while the keyboard is up, and fits again once it is down', () => {
    const { store } = ofPages(2)
    const was = store.camera.scale
    viewport.typing = true
    try {
      store.measured(1180, 320)
      expect(store.camera.scale).toBe(was)
    } finally {
      viewport.typing = false
    }
    store.measured(1180, 320)
    expect(store.camera.scale).toBe(store.opening)
    expect(store.camera.scale).toBeLessThan(was)
  })
  test('fits a notebook whose pages arrive after it was measured', () => {
    const first = ofPages(2, '/space/Late.pages')
    first.store.part()
    const late = opened('{}', '/space/Late.pages', { width: 700, height: 722 })
    late.store.edit(() => readCanvas(first.note.text))
    late.store.measured(700, 722)
    expect(late.store.camera.scale).toBeCloseTo((700 - 56) / A4.width, 6)
  })
})
describe('writing on a small screen', () => {
  const node = { id: 'words', type: 'text', x: 40, y: 200, width: 240, height: 40, text: 'a', bare: true } as const
  function near() {
    const { store } = opened(blankPages(), '/space/Phone.pages', { width: 390, height: 700 })
    const was = store.camera
    store.place(node)
    store.comesNear(node)
    return { store, was }
  }
  test('comes near the text, and the view is as before once the writing ends', () => {
    const { store, was } = near()
    expect(store.camera).toMatchObject({ x: 219, scale: 1 })
    viewport.typing = true
    store.measured(390, 380)
    viewport.typing = false
    store.camera = { ...store.camera, y: 400 }
    expect(store.camera.y).toBe(400)
    store.editing = null
    expect(store.camera).toEqual(was)
    store.measured(390, 700)
    expect(store.camera).toEqual(was)
    store.edit((canvas) => movedBy(canvas, ['words'], 0, 400))
    store.editing = 'words'
    store.comesNear({ ...node, y: 600 })
    expect(store.camera.y).toBeCloseTo(620)
  })
  test('and fits a screen that was turned while it was written', () => {
    const { store } = near()
    store.zoomAt({ x: 0, y: 0 }, 1.5)
    store.measured(800, 390)
    store.editing = null
    store.measured(800, 390)
    expect(store.camera.scale).toBe(store.opening)
  })
  test('and a page turned to meanwhile stays the page in sight', () => {
    const { store } = near()
    store.addPage()
    store.turnTo(2)
    store.editing = null
    expect(store.showing).toBe(2)
  })
})
describe('turning to a page', () => {
  test('puts its top at the top of the pane', () => {
    const { store } = ofPages(4)
    store.turnTo(3)
    expect(store.showing).toBe(3)
    expect(store.top).toBeCloseTo((store.pages[2]?.y ?? 0) - 28 / store.camera.scale, 0)
  })
  test('and never past the pages there are', () => {
    const { store } = ofPages(3)
    store.turnTo(99)
    expect(store.showing).toBe(3)
  })
})
describe('the scroll position is where the view stands', () => {
  test('is set only where a person asks for a place, never by a scroll or its end (lxorb/orden-issues#3452)', () => {
    const sources = import.meta.glob<string>(['./*.{ts,svelte}', '!./*.test.ts'], {
      query: '?raw',
      import: 'default',
      eager: true,
    })
    const settersOf = (file: string, sets: RegExp) => {
      let inside = ''
      return (sources[file] ?? '').split('\n').flatMap((line) => {
        inside = /^ {2}(?:[a-z]+ )*(\$?\w+)\(.*\{$/.exec(line)?.[1] ?? inside
        return sets.test(line) ? [inside] : []
      })
    }
    const scrolls = /scroll(?:To|By|IntoView)\(|scroll(?:Top|Left) [-+]?= |onscrollend/
    const scrollers = Object.keys(sources).filter((file) => settersOf(file, scrolls).length)
    expect(scrollers).toEqual(['./Pages.svelte'])
    expect(settersOf('./Pages.svelte', scrolls)).toEqual(['$effect', 'onscroll'])
    expect(new Set(settersOf('./store.svelte.ts', /\.(?:look|zoomNow)\(|this\.camera = /))).toEqual(
      new Set(['coveredBy', 'show', 'scrolled', 'turnTo', 'stand', 'zoomAt', 'pinch', 'fitPage', 'zoomTo']),
    )
  })
  test('a view set and read back through the scroller is the same view, at both ends too', () => {
    const { store } = ofPages(3)
    store.zoomTo(2.5)
    for (const y of [-1e6, 900, 1e6]) {
      store.look({ x: 60, y, scale: 2.5 })
      const { at, width, height } = store.room
      const { camera } = store
      expect(at.top).toBeGreaterThanOrEqual(0)
      expect(at.top).toBeLessThanOrEqual(height - store.pane.height + 1e-6)
      expect(at.left).toBeLessThanOrEqual(width - store.pane.width + 1e-6)
      store.scrolled(at.left, at.top > 500 ? at.top - 300 : at.top + 300)
      expect(store.camera).not.toEqual(camera)
      store.scrolled(at.left, at.top)
      expect(store.camera.y).toBeCloseTo(camera.y, 6)
      expect(store.camera.x).toBeCloseTo(camera.x, 6)
    }
  })
  test('the closest zoom keeps a long notebook inside what an engine scrolls exactly', () => {
    const { store } = opened()
    store.edit((canvas) => {
      let made = canvas
      for (let at = 1; at < 500; at++) made = added(made, null).canvas
      return made
    })
    store.zoomTo(32)
    expect(store.camera.scale).toBeGreaterThan(13)
    expect(store.room.height).toBeLessThan(8_010_000)
  })
})
function played() {
  const waiting = new Map<number, FrameRequestCallback>()
  let next = 0
  let now = 0
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    next += 1
    waiting.set(next, run)
    return next
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void waiting.delete(id))
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  return {
    waiting,
    frame() {
      now += 1000 / 60
      const due = [...waiting.values()]
      waiting.clear()
      for (const run of due) run(now)
    },
  }
}
function unplayed() {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
}
describe('a notebook zooms smoothly', () => {
  afterEach(unplayed)
  const under = (store: InstanceType<typeof PagesStore>, at: { x: number; y: number }) =>
    store.camera.y + (at.y - store.pane.height / 2) / store.camera.scale
  test.each([
    ['a zoom key', (store: InstanceType<typeof PagesStore>) => store.zoomBy(1.2), { x: 590, y: 361 }, 1.2],
    [
      'a turn of the wheel with Ctrl',
      (store: InstanceType<typeof PagesStore>) => store.glideAt({ x: 590, y: 120 }, 1 / 1.2),
      { x: 590, y: 120 },
      1 / 1.2,
    ],
  ])('%s glides there over frames that each move a little, and keeps the line under it', (_name, zoom, at, by) => {
    const clock = played()
    const { store } = ofPages(3)
    store.camera = store.held({ x: 0, y: store.tall / 2, scale: 1 })
    const line = under(store, at)
    zoom(store)
    expect(store.camera.scale).toBe(1)
    let before = 1
    let sharpest = 0
    for (let one = 0; one < 90 && clock.waiting.size; one++) {
      clock.frame()
      const step = Math.abs(Math.log(store.camera.scale / before))
      sharpest = Math.max(sharpest, step)
      before = store.camera.scale
      expect(under(store, at)).toBeCloseTo(line, 6)
    }
    expect(clock.waiting.size).toBe(0)
    expect(store.camera.scale).toBeCloseTo(by, 9)
    expect(sharpest).toBeLessThan(Math.abs(Math.log(by)) * 0.25)
  })
  test('a pinch takes over a glide that is still going', () => {
    const clock = played()
    const { store } = ofPages(3)
    store.camera = store.held({ x: 0, y: store.tall / 2, scale: 1 })
    store.zoomBy(2)
    clock.frame()
    clock.frame()
    store.zoomAt({ x: 590, y: 361 }, 0.8)
    const pinched = store.camera
    for (let one = 0; one < 30; one++) clock.frame()
    expect(store.camera).toEqual(pinched)
  })
})
test('where a page’s paper is read from names the note it is shared as, when it is shared on its own', () => {
  const note = new NoteDoc(
    {
      kind: 'pages',
      path: null,
      name: 'Lecture.pages',
      text: blankPages(),
      dirty: false,
      lent: { id: 'note-1', to: 'ada' },
    },
    () => undefined,
  )
  const store = new PagesStore(new Tab(note, 'pane'))
  expect(store.paperAt('Lecture.pdf', null)).toEqual({
    file: 'Lecture.pdf',
    note: { shared: 'note-1', vault: false },
    root: null,
    card: false,
  })
})
