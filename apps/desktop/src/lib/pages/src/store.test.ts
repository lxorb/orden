import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
const { NoteDoc, Tab } = await import('../../documents/src/api')
const { MOST_OF_A_PAGE, PagesStore, PEEK, READING } = await import('./store.svelte')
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
  test('opens on one page, as large as most of the page still in sight allows', () => {
    const { store } = opened()
    expect(store.pages.length).toBe(1)
    expect(store.camera.scale).toBeCloseTo((722 - 56) / (MOST_OF_A_PAGE * A4.height), 6)
  })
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
  test('goes in at the end and says which page it is', () => {
    const { store } = opened()
    expect(store.addPage()).toBe(2)
    expect(store.pages.length).toBe(2)
    expect(store.addPage()).toBe(3)
  })
  test('takes the size and the ruling of the one it follows', () => {
    const { store } = opened(blankPages('letter'))
    store.addPage()
    const [first, second] = store.pages
    expect(second?.paper).toBe(first?.paper)
    expect(second?.pattern).toBe(first?.pattern)
  })
  test('goes in after the page named, rather than at the end', () => {
    const { store } = ofPages(3)
    const second = store.pages[1]
    if (!second) throw new Error('no second page')
    expect(store.addPage(second.id)).toBe(3)
    expect(store.pages.length).toBe(4)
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
  test('is taken back whole by one undo', () => {
    const { store } = opened()
    store.addPage()
    expect(store.pages.length).toBe(2)
    expect(store.canUndo).toBe(true)
    store.undo()
    expect(store.pages.length).toBe(1)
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
      store.follow()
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
    store.follow()
    store.undo()
    expect(store.pages.length).toBe(1)
  })
  test('and put back again by redo', () => {
    const { store } = opened()
    store.addPage()
    store.undo()
    store.redo()
    expect(store.pages.length).toBe(2)
  })
  test('reaches the file, so a page is a page after the note is closed', () => {
    const { store, note } = opened()
    store.addPage()
    store.part()
    expect(pagesOf(readCanvas(note.text))).toHaveLength(2)
  })
  test('and is refused outright in a space somebody shared to read', () => {
    const { store } = opened()
    store.readOnly = true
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
    store.readOnly = true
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
    expect(store.camera.y).toBeCloseTo(store.range.last, 6)
  })
  test('and stops at the paper in a note nobody may write in', () => {
    const { store } = ofPages(3)
    store.readOnly = true
    store.camera = store.held({ ...store.camera, y: 10_000 })
    expect(belowPaper(store)).toBeLessThan(GUTTER)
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
  test('on a short pane, never so close that less than most of a page is in sight', () => {
    const store = at(1200, 500)
    expect((500 - 56) / store.camera.scale).toBeGreaterThanOrEqual(MOST_OF_A_PAGE * A4.height - 0.001)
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
  test('and one to one is one to one', () => {
    const { store } = ofPages(2)
    store.zoomTo(1)
    expect(store.camera.scale).toBe(1)
  })
  test('zooms in far past a canvas, to 3200%, and no further', () => {
    const { store } = ofPages(2)
    for (let step = 0; step < 40; step++) store.zoomBy(1.2)
    expect(store.camera.scale).toBe(32)
    store.camera = { ...store.camera, scale: 100 }
    expect(store.camera.scale).toBe(32)
  })
  test('the paper stays fitted while nobody has chosen a zoom', () => {
    const { store } = ofPages(2)
    store.measured(800, 722)
    expect(store.camera.scale).toBeCloseTo((800 - 56) / A4.width, 6)
  })
  test('and a zoom the reader chose survives the pane being resized', () => {
    const { store } = ofPages(2)
    store.zoomTo(1)
    store.measured(800, 722)
    expect(store.camera.scale).toBe(1)
  })
  test('and survives the app being started again', () => {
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
  test('works the same in a note of sixty pages', () => {
    const { store } = ofPages(60)
    expect(store.pages.length).toBe(60)
    store.turnTo(60)
    expect(store.showing).toBe(60)
    expect(store.tall).toBe(60 * A4.height + 59 * GUTTER)
  })
})
describe('a scroll that comes to rest', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.stubGlobal('localStorage', memoryStorage())
  })
  function resting(by: number) {
    vi.stubGlobal('requestAnimationFrame', undefined)
    const { store } = ofPages(3)
    store.turnTo(2)
    const aligned = store.top
    store.camera = store.held({ ...store.camera, y: store.camera.y + by / store.camera.scale })
    return { store, aligned }
  }
  test('a little past the top of a page settles on it', () => {
    const { store, aligned } = resting(30)
    expect(store.snapToPage()).toBe(true)
    expect(store.top).toBeCloseTo(aligned, 3)
    expect(store.showing).toBe(2)
  })
  test('a little short of it settles on it too', () => {
    const { store, aligned } = resting(-30)
    expect(store.snapToPage()).toBe(true)
    expect(store.top).toBeCloseTo(aligned, 3)
  })
  test('far from any page edge stays where it came to rest', () => {
    const { store } = resting(200)
    const top = store.top
    expect(store.snapToPage()).toBe(false)
    expect(store.top).toBe(top)
  })
  test('is measured on the screen, so a close zoom snaps only as near', () => {
    vi.stubGlobal('requestAnimationFrame', undefined)
    const { store } = ofPages(3)
    store.zoomTo(4)
    store.turnTo(2)
    const aligned = store.top
    store.camera = store.held({ ...store.camera, y: store.camera.y + 30 / 4 })
    expect(store.snapToPage()).toBe(true)
    expect(store.top).toBeCloseTo(aligned, 3)
    store.camera = store.held({ ...store.camera, y: store.camera.y + 60 / 4 })
    expect(store.snapToPage()).toBe(false)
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
  vi.stubGlobal('localStorage', memoryStorage())
}
describe('a step of a mouse wheel', () => {
  function gliding() {
    const clock = played()
    const { store } = ofPages(6)
    store.turnTo(2)
    const frames = (count: number) => {
      for (let one = 0; one < count; one++) clock.frame()
    }
    return { store, top: store.top, step: 120 / store.camera.scale, frames }
  }
  afterEach(unplayed)
  test('glides, most of the way at once, and is there soon', () => {
    const { store, top, step, frames } = gliding()
    store.scrollBy({ x: 0, y: 120 }, true)
    frames(3)
    expect(store.top).toBeGreaterThan(top + step / 2)
    expect(store.top).toBeLessThan(top + step)
    frames(6)
    expect(store.top).toBeCloseTo(top + step, 6)
  })
  test('adds to the steps before it that still glide', () => {
    const { store, top, step, frames } = gliding()
    for (let turn = 0; turn < 5; turn++) {
      store.scrollBy({ x: 0, y: 120 }, true)
      frames(2)
    }
    frames(12)
    expect(store.top).toBeCloseTo(top + 5 * step, 6)
  })
  test('goes on from where the page stands when it cuts off a turn to a page', () => {
    const { store, step, frames } = gliding()
    store.glideTo(6)
    frames(6)
    const { top } = store
    store.scrollBy({ x: 0, y: 120 }, true)
    frames(12)
    expect(store.top).toBeCloseTo(top + step, 6)
  })
  test('that ends near the top of a page settles on it, even when the look comes before the glide is over', () => {
    const { store, top, frames } = gliding()
    store.scrollBy({ x: 0, y: -170 }, false)
    store.scrollBy({ x: 0, y: 200 }, true)
    frames(2)
    expect(store.snapToPage()).toBe(true)
    frames(24)
    expect(store.top).toBeCloseTo(top, 6)
  })
})
describe('a glide to a page that is still going', () => {
  function frames() {
    const waiting = new Map<number, FrameRequestCallback>()
    let next = 0
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
      next += 1
      waiting.set(next, run)
      return next
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      waiting.delete(id)
    })
    return () => {
      for (let round = 0; round < 100 && waiting.size; round++) {
        const due = [...waiting.entries()]
        waiting.clear()
        for (const [, run] of due) run(0)
      }
    }
  }
  test.each([
    ['a page turned to', (store: InstanceType<typeof PagesStore>) => store.turnTo(2), 2],
    ['a page fitted', (store: InstanceType<typeof PagesStore>) => store.fitPage(), 1],
    ['a zoom', (store: InstanceType<typeof PagesStore>) => store.zoomBy(1.5), 1],
  ])('gives way to %s', (_name, move, page) => {
    vi.useFakeTimers()
    const settle = frames()
    const { store } = ofPages(6)
    store.glideTo(6)
    vi.advanceTimersByTime(100)
    move(store)
    const after = store.camera
    vi.advanceTimersByTime(1000)
    settle()
    expect(store.camera).toEqual(after)
    expect(store.showing).toBe(page)
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.stubGlobal('localStorage', memoryStorage())
  })
})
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
    note: null,
    root: null,
    shared: 'note-1',
  })
})
