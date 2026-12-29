// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  bringsLayer,
  cutOf,
  dims,
  HELD,
  coverOver,
  hushArrivals,
  HOLDS_AT_MOST,
  strangerOver,
  moving,
  noticeRows,
  OVER,
  reachOf,
  watchArrivals,
  type Layer,
} from './covers'

const layersOver = (hole: HTMLElement): Layer[] => coverOver(hole).layers
const PAGE = { x: 300, y: 100, width: 900, height: 600 }
function float(x: number, y: number, width: number, height: number, radius = 8): Layer {
  return { box: { x, y, width, height }, radius }
}
function boxed(selector: string, box: { x: number; y: number; width: number; height: number }): HTMLElement {
  const node = document.querySelector<HTMLElement>(selector)!
  node.getBoundingClientRect = () => DOMRect.fromRect(box)
  return node
}
describe('what of a page the app is over', () => {
  test('nothing open is nothing over it', () => {
    expect(cutOf(PAGE, [])).toBeNull()
  })
  test('a menu over the file list leaves the page alone', () => {
    expect(cutOf(PAGE, [float(20, 200, 220, 300)])).toBeNull()
  })
  test("a tab's card over the strip and not the page leaves it alone", () => {
    expect(cutOf(PAGE, [float(320, 30, 256, 70)])).toBeNull()
  })
  test('a card hanging over the page is cut out of it, in the page’s own coordinates', () => {
    expect(cutOf(PAGE, [float(320, 30, 256, 216)])).toEqual({
      all: false,
      hollows: [{ x: 20, y: -70, width: 256, height: 216, radius: 8 }],
    })
  })
  test('each layer over the page is its own hollow', () => {
    const cut = cutOf(PAGE, [float(400, 120, 200, 300), float(620, 140, 180, 200), float(0, 0, 10, 10)])
    expect(cut?.all).toBe(false)
    expect(cut?.hollows).toHaveLength(2)
  })
  test('a scrim is never cut from the page, and the sheet on it is a hollow of its own box', () => {
    document.body.innerHTML =
      '<div class="hole"></div><div class="orden-scrim"></div><div class="orden-layer sheet"></div>'
    const hole = boxed('.hole', PAGE)
    boxed('.orden-scrim', { x: 0, y: 0, width: 1200, height: 800 })
    boxed('.sheet', { x: 400, y: 150, width: 500, height: 400 })
    expect(cutOf(PAGE, layersOver(hole))).toEqual({
      all: false,
      hollows: [{ x: 100, y: 50, width: 500, height: 400, radius: 0, through: false }],
    })
  })
  test('something unmarked over the page cuts nothing: it is named, from its outermost part beside the page inwards, as what should have been a layer (lxorb/orden-issues#2193)', () => {
    document.body.innerHTML =
      '<main><div class="hole"></div></main><div class="wrap wide"><span class="tip"></span></div>'
    const hole = boxed('.hole', PAGE)
    boxed('.wrap', { x: 700, y: 350, width: 100, height: 100 })
    const tip = document.querySelector('.tip')!
    document.elementFromPoint = (x: number, y: number) => (x >= 700 && x <= 800 && y >= 350 && y <= 450 ? tip : hole)
    try {
      expect(cutOf(PAGE, layersOver(hole))).toBeNull()
      expect(strangerOver(hole)).toBe('div.wrap.wide > span.tip')
    } finally {
      Reflect.deleteProperty(document, 'elementFromPoint')
    }
  })
  test("a layer at rest at no opacity is still over the page, as a pane's drop zone waits there to light up under a drag (lxorb/orden-issues#2193)", () => {
    document.body.innerHTML = '<div class="hole"></div><div class="zone" data-covers style="opacity: 0"></div>'
    const hole = boxed('.hole', PAGE)
    boxed('.zone', { x: 700, y: 350, width: 100, height: 100 })
    expect(cutOf(PAGE, layersOver(hole))).toEqual({
      all: false,
      hollows: [{ x: 400, y: 250, width: 100, height: 100, radius: 0, through: false }],
    })
  })
  test('a layer hidden by a layer that holds it hides itself, which is no broken rule; only a plain holder hiding it by its style is one (lxorb/orden-issues#2193)', () => {
    document.body.innerHTML =
      '<div class="hole"></div><div class="orden-bubble" style="visibility: hidden"><div data-covers></div></div><section style="display: none"><div class="orden-layer"></div></section>'
    const hole = boxed('.hole', PAGE)
    expect(coverOver(hole).held).toBe(document.querySelector('.orden-layer'))
    document.querySelector('section')!.remove()
    expect(coverOver(hole).held).toBeNull()
  })
  test('a CodeMirror tooltip over the page is a layer, as every tooltip CodeMirror draws carries cm-tooltip (lxorb/orden-issues#2193)', () => {
    document.body.innerHTML = '<div class="hole"></div><div class="cm-editor"><div class="cm-tooltip"></div></div>'
    const hole = boxed('.hole', PAGE)
    boxed('.cm-tooltip', { x: 700, y: 350, width: 100, height: 100 })
    expect(cutOf(PAGE, layersOver(hole))).toEqual({
      all: false,
      hollows: [{ x: 400, y: 250, width: 100, height: 100, radius: 0, through: false }],
    })
  })
  test('a layer with no size yet is not over anything', () => {
    expect(cutOf(PAGE, [float(400, 120, 0, 0)])).toBeNull()
  })
  test('a layer only touching the edge of the page is not over it', () => {
    expect(cutOf(PAGE, [float(100, 100, 200, 100)])).toBeNull()
  })
})
describe('a layer with a shadow over a page that holds its picture', () => {
  test('a shadow reaches as far as its offset, blur and spread together, and one drawn inside reaches nowhere', () => {
    expect(reachOf('none')).toBe(0)
    expect(reachOf('rgba(0, 0, 0, 0.7) 0px 24px 64px -12px')).toBe(76)
    expect(reachOf('rgba(16, 24, 40, 0.12) 0px 8px 24px -6px, rgb(0, 0, 0) 0px 0px 0px 1px inset')).toBe(26)
    expect(reachOf('color(srgb 0 0 0 / 0.5) 0px 1px 2px 0px')).toBe(3)
  })
  test('is cut with its shadow once the picture is there, and to its own box until then', () => {
    const menu: Layer = { ...float(400, 200, 200, 300), reach: 26 }
    expect(cutOf(PAGE, [menu])?.hollows).toEqual([{ x: 100, y: 100, width: 200, height: 300, radius: 8 }])
    expect(cutOf(PAGE, [menu], true)?.hollows).toEqual([{ x: 74, y: 74, width: 252, height: 352, radius: 34 }])
  })
  test('beside the page, only its shadow falling on the page is cut', () => {
    const menu: Layer = { ...float(80, 200, 210, 300), reach: 26 }
    expect(cutOf(PAGE, [menu])).toBeNull()
    expect(cutOf(PAGE, [menu], true)?.hollows).toHaveLength(1)
  })
  test('a layer is measured with the shadow it draws', () => {
    document.body.innerHTML =
      '<div class="hole"></div><div class="orden-layer" style="box-shadow: 0px 8px 24px -6px black"></div>'
    const hole = boxed('.hole', PAGE)
    boxed('.orden-layer', { x: 400, y: 150, width: 200, height: 100 })
    expect(layersOver(hole)[0]?.reach).toBe(26)
  })
})
describe('a scrim that dims the app', () => {
  test('dims a page it lies over, and a clear one that only catches presses does not', () => {
    document.body.innerHTML = '<div class="hole"></div><div class="orden-scrim"></div>'
    const hole = boxed('.hole', PAGE)
    const scrim = boxed('.orden-scrim', { x: 0, y: 0, width: 1200, height: 800 })
    expect(dims(hole)).toBe(true)
    scrim.classList.add('is-clear')
    expect(dims(hole)).toBe(false)
    scrim.classList.remove('is-clear')
    boxed('.orden-scrim', { x: 0, y: 0, width: 200, height: 800 })
    expect(dims(hole)).toBe(false)
  })
})
describe("the notices row's cards", () => {
  function row(): { hole: HTMLElement; notices: HTMLElement; toast: HTMLElement } {
    document.body.innerHTML = `
      <div data-panes>
        <div class="hole"></div>
        <div class="notices" data-notices><div class="toast" role="status"><p>Deleted</p></div></div>
      </div>`
    const find = (selector: string) => document.querySelector<HTMLElement>(selector)!
    return { hole: find('.hole'), notices: find('[data-notices]'), toast: find('.toast') }
  }
  test('each card is a layer the page is cut round, and the row is not', () => {
    const { hole, notices, toast } = row()
    const found = layersOver(hole)
    expect(found.map((one) => one.node)).toEqual([toast])
    expect(found.some((one) => one.node === notices)).toBe(false)
  })
  test('a layer hidden with what it stands in is no layer', () => {
    document.body.innerHTML = `
      <div class="hole"></div>
      <div class="column" style="visibility: hidden"><div class="orden-bubble hint"></div></div>
      <div class="orden-layer"></div>`
    const hidden = document.querySelector('.hint')!
    const drawn = document.querySelector('.orden-layer')!
    const visible = (one: Element) => one !== hidden
    for (const one of [hidden, drawn]) Object.assign(one, { checkVisibility: () => visible(one) })
    const found = layersOver(document.querySelector<HTMLElement>('.hole')!)
    expect(found.map((one) => one.node)).toEqual([drawn])
  })
  test('the row is what a page watches to hear a card come or go', () => {
    const { notices } = row()
    expect(noticeRows()).toEqual([notices])
  })
})
describe('a layer that keeps itself out while the pointer rests at the window’s edge', () => {
  test('is cut from a page from that edge, so the pointer resting there is on the app', () => {
    document.body.innerHTML = `
      <div class="hole"></div>
      <aside data-covers="edge"></aside>
      <div data-covers></div>`
    const [peek, other] = [...document.querySelectorAll('[data-covers]')]
    const at = { x: 8, y: 50, width: 240, height: 400 }
    for (const one of [peek, other]) one!.getBoundingClientRect = () => DOMRect.fromRect(at)
    const found = layersOver(document.querySelector<HTMLElement>('.hole')!)
    expect(found.find((one) => one.node === peek)?.box).toEqual({ x: 0, y: 50, width: 248, height: 400 })
    expect(found.find((one) => one.node === other)?.box).toEqual(at)
  })
})
describe('the pointer over a cut', () => {
  test.each([
    [
      'a tooltip lets it through to the page',
      '<div class="orden-bubble" style="pointer-events: none"><b></b></div>',
      true,
    ],
    ['a menu keeps it', '<div class="orden-layer"></div>', false],
    [
      'a button deep in a row that lets it through keeps it',
      '<div data-covers style="pointer-events: none"><p><button style="pointer-events: auto"></button></p></div>',
      false,
    ],
  ])('%s', (_, markup, through) => {
    document.body.innerHTML = `<div class="hole"></div>${markup}`
    for (const one of document.querySelectorAll<HTMLElement>('b, p')) one.style.pointerEvents = 'none'
    const hole = boxed('.hole', PAGE)
    document.body.lastElementChild!.getBoundingClientRect = () => DOMRect.fromRect({ ...PAGE, width: 50 })
    for (const whole of [false, true]) {
      expect(cutOf(PAGE, layersOver(hole), whole)?.hollows.map((one) => one.through)).toEqual([through])
    }
  })
})
describe("a swipe's arrow over a page", () => {
  function swipe(stage: 'tracking' | 'went'): HTMLElement {
    document.body.innerHTML = `
      <div class="hole"></div>
      <div class="track ${stage === 'went' ? '' : 'orden-swipe-room'}"><div class="orden-swipe"></div></div>`
    return document.querySelector<HTMLElement>('.hole')!
  }
  test('while the fingers are on, its room is never cut, and the circle is a layer', () => {
    const found = layersOver(swipe('tracking'))
    expect(found.map((one) => one.node?.classList.contains('orden-swipe'))).toEqual([true])
  })
  test('bursting on its way out, it is the circle alone', () => {
    const found = layersOver(swipe('went'))
    expect(found.map((one) => one.node?.classList.contains('orden-swipe'))).toEqual([true])
  })
})
describe('a page over the notices', () => {
  test('keeps its whole box and is cut round each card alone', () => {
    const cut = cutOf(PAGE, [float(850, 640, 330, 52), float(600, 620.6, 200, 72)])
    expect(cut?.all).toBe(false)
    expect(cut?.hollows).toEqual([
      { x: 550, y: 540, width: 330, height: 52, radius: 8 },
      { x: 300, y: 520.6, width: 200, height: 72, radius: 8 },
    ])
  })
})
describe('a layer arriving by itself', () => {
  function record(target: Node, added: Node[] = [], removed: Node[] = []) {
    const list = (nodes: Node[]) => nodes as unknown as NodeList
    return { target, addedNodes: list(added), removedNodes: list(removed) }
  }
  test('is heard as it comes, and as it goes', () => {
    document.body.innerHTML = '<div class="orden-layer"></div><p>words</p>'
    const layer = document.querySelector('.orden-layer')!
    const words = document.querySelector('p')!
    expect(bringsLayer(record(document.body, [layer]))).toBe(true)
    expect(bringsLayer(record(document.body, [], [layer]))).toBe(true)
    expect(bringsLayer(record(document.body, [words, document.createTextNode('x')]))).toBe(false)
  })
  test('so is whatever a page is judged covered by, and nothing it is not (lxorb/orden-issues#2295)', () => {
    const classed = (selector: string) => /^\.[\w-]+(?::not\(\.[\w-]+\))?$/.exec(selector)?.[0].split(':')[0]
    const unclassed: Record<string, string> = {
      '[data-covers]': '<div data-covers></div>',
      '[data-notices] > *': '<div data-notices><div></div></div>',
    }
    const selectors = Object.values(OVER).flat()
    expect(Object.keys(unclassed).sort()).toEqual(selectors.filter((one) => !classed(one)).sort())
    const made = (markup: string): Element => {
      document.body.innerHTML = `<div class="hole"></div>${markup}`
      const one = document.body.lastElementChild!
      return one.firstElementChild ?? one
    }
    const covering = selectors.map((one) => {
      const name = classed(one)
      return [one, () => made(name ? `<div class="${name.slice(1)}"></div>` : unclassed[one]!)] as const
    })
    const bare = ['orden-scrim is-clear', 'orden-swipe-room', 'words'].map(
      (kind) => [kind, () => made(`<div class="${kind}"></div>`)] as const,
    )
    const heard = [...covering, ...bare].map(([kind, make]) => {
      const one = make()
      const hole = boxed('.hole', PAGE)
      if (covering.some(([covers]) => covers === kind)) expect(one.matches(kind)).toBe(true)
      one.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 0, width: 1200, height: 800 })
      const judged = layersOver(hole).length > 0 || dims(hole)
      return [kind, judged, bringsLayer(record(document.body, [one])), bringsLayer(record(document.body, [], [one]))]
    })
    expect(heard).toEqual([
      ...covering.map(([kind]) => [kind, true, true, true]),
      ...bare.map(([kind]) => [kind, false, false, false]),
    ])
  })
  test('inside whatever brought it', () => {
    document.body.innerHTML = '<section><div><span class="orden-bubble"></span></div></section>'
    expect(bringsLayer(record(document.body, [document.querySelector('section')!]))).toBe(true)
  })
  test('and any card in the notices row, which once taken out is in no row', () => {
    document.body.innerHTML = '<div data-notices></div>'
    const card = document.createElement('div')
    expect(bringsLayer(record(document.querySelector('[data-notices]')!, [], [card]))).toBe(true)
  })
  test('a layer marked rather than shaped is a hollow of its own box, whatever the mark says', () => {
    document.body.innerHTML = '<div data-covers class="ghost"></div><div data-covers="all" class="catch"></div>'
    boxed('.ghost', { x: 400, y: 120, width: 100, height: 50 })
    boxed('.catch', { x: 0, y: 0, width: 1200, height: 800 })
    const cut = cutOf(PAGE, layersOver(document.createElement('div')))
    expect(cut?.all).toBe(false)
    expect(cut?.hollows).toEqual([
      { x: 100, y: 20, width: 100, height: 50, radius: 0, through: false },
      { x: -300, y: -100, width: 1200, height: 800, radius: 0, through: false },
    ])
  })
  test('and as one is shown, hidden or moved in place, or what holds one is', () => {
    document.body.innerHTML =
      '<div class="bar" data-covers></div><section><span class="orden-bubble"></span></section><p></p>'
    const changed = (target: Node) => ({ ...record(target), type: 'attributes' as const })
    expect(bringsLayer(changed(document.querySelector('.bar')!))).toBe(true)
    expect(bringsLayer(changed(document.querySelector('section')!))).toBe(true)
    expect(bringsLayer(changed(document.querySelector('p')!))).toBe(false)
  })
  test('a layer shown by its style is heard before the next frame', async () => {
    document.body.innerHTML = '<div class="orden-layer" style="visibility: hidden"></div><p></p>'
    let heard = 0
    const stop = watchArrivals(() => (heard += 1))
    document.querySelector<HTMLElement>('.orden-layer')!.style.visibility = ''
    await Promise.resolve()
    expect(heard).toBe(1)
    document.querySelector('p')!.setAttribute('style', 'color: red')
    await Promise.resolve()
    expect(heard).toBe(1)
    stop()
  })
  test('every page is told, by one watch on the window', async () => {
    document.body.innerHTML = '<main></main>'
    let one = 0
    let other = 0
    const stopOne = watchArrivals(() => (one += 1))
    const stopOther = watchArrivals(() => (other += 1))
    document.querySelector('main')!.append(Object.assign(document.createElement('div'), { className: 'orden-screen' }))
    await Promise.resolve()
    expect([one, other]).toEqual([1, 1])
    document.querySelector('main')!.append(document.createElement('p'))
    await Promise.resolve()
    expect([one, other]).toEqual([1, 1])
    stopOne()
    document.querySelector('.orden-screen')!.remove()
    await Promise.resolve()
    expect([one, other]).toEqual([1, 2])
    stopOther()
    document.querySelector('main')!.append(Object.assign(document.createElement('div'), { className: 'orden-layer' }))
    await Promise.resolve()
    expect([one, other]).toEqual([1, 2])
  })
})
describe('a layer going', () => {
  const changed = (target: Node, attributeName: string, oldValue: string | null) => ({
    target,
    addedNodes: [] as unknown as NodeList,
    removedNodes: [] as unknown as NodeList,
    type: 'attributes' as const,
    attributeName,
    oldValue,
  })
  test('is heard as its mark comes off, so the page takes back its place', () => {
    document.body.innerHTML = '<aside class="side"></aside><p class="words"></p>'
    const side = document.querySelector('aside')!
    expect(bringsLayer(changed(side, 'data-covers', ''))).toBe(true)
    expect(bringsLayer(changed(side, 'class', 'side orden-layer'))).toBe(true)
    expect(bringsLayer(changed(document.querySelector('p')!, 'class', 'words old'))).toBe(false)
  })
  test('and a scrim is heard as it turns clear or dim (lxorb/orden-issues#2295)', () => {
    document.body.innerHTML = '<div class="orden-scrim is-clear"></div>'
    const scrim = document.querySelector('.orden-scrim')!
    expect(bringsLayer(changed(scrim, 'class', 'orden-scrim'))).toBe(true)
    scrim.classList.remove('is-clear')
    expect(bringsLayer(changed(scrim, 'class', 'orden-scrim is-clear'))).toBe(true)
  })
})
describe('a layer on its way in', () => {
  afterEach(() => {
    Reflect.deleteProperty(document, 'getAnimations')
  })
  function sliding(from: number, to: number) {
    document.body.innerHTML = '<div class="hole"></div><aside data-covers></aside>'
    const hole = document.querySelector<HTMLElement>('.hole')!
    const side = document.querySelector('aside')!
    let ended = false
    const box = (x: number) => ({ x, y: 6, width: 280, height: 700, top: 6, left: x, right: x + 280, bottom: 706 })
    side.getBoundingClientRect = () => box(ended ? to : from) as DOMRect
    hole.getBoundingClientRect = () => box(0) as DOMRect
    const slide = {
      playState: 'running',
      playbackRate: 1,
      effect: {
        target: side,
        pseudoElement: null,
        getComputedTiming: () => ({ endTime: 130 }),
        getKeyframes: () => [
          { offset: 0, transform: `translateX(${from - to}px)` },
          { offset: 1, easing: 'ease-out', transform: 'none' },
        ],
      },
    }
    const asked: Keyframe[][] = []
    side.animate = ((frames: Keyframe[]) => {
      asked.push(frames)
      ended = true
      return { cancel: () => (ended = false) }
    }) as unknown as typeof side.animate
    Object.defineProperty(document, 'getAnimations', {
      value: () => [slide as unknown as Animation],
      configurable: true,
    })
    return { hole, side, asked, ended: () => ended }
  }
  test('is cut where it comes to rest, from its first frame, and not a frame behind its slide', () => {
    const { hole, asked, ended } = sliding(-290, 6)
    const [found] = layersOver(hole)
    expect(found?.box).toEqual({ x: -290, y: 6, width: 576, height: 700 })
    expect(asked).toEqual([[{ transform: 'none' }]])
    expect(ended()).toBe(false)
    expect(moving(hole)).toBe(true)
  })
  test('keeps whatever it covers at each step on its way out', () => {
    const { hole } = sliding(6, -290)
    expect(layersOver(hole)[0]?.box).toEqual({ x: -290, y: 6, width: 576, height: 700 })
  })
  test('a small thing flying far across the page is a hollow of itself, never of the whole way it goes (#2553)', () => {
    document.body.innerHTML = '<div class="hole"></div><div class="orden-layer"></div>'
    const hole = document.querySelector<HTMLElement>('.hole')!
    const flyer = document.querySelector<HTMLElement>('.orden-layer')!
    let ended = false
    const at = (x: number, y: number) => ({
      x,
      y,
      width: 28,
      height: 28,
      top: y,
      left: x,
      right: x + 28,
      bottom: y + 28,
    })
    flyer.getBoundingClientRect = () => (ended ? at(960, 4) : at(300, 400)) as DOMRect
    hole.getBoundingClientRect = () =>
      ({ x: 0, y: 0, width: 1000, height: 700, top: 0, left: 0, right: 1000, bottom: 700 }) as DOMRect
    flyer.animate = (() => {
      ended = true
      return { cancel: () => (ended = false) }
    }) as unknown as typeof flyer.animate
    const flight = {
      playState: 'running',
      playbackRate: 1,
      effect: {
        target: flyer,
        pseudoElement: null,
        getComputedTiming: () => ({ endTime: 500 }),
        getKeyframes: () => [
          { offset: 0, transform: 'none' },
          { offset: 1, transform: 'translate(660px, -396px)' },
        ],
      },
    }
    Object.defineProperty(document, 'getAnimations', {
      value: () => [flight as unknown as Animation],
      configurable: true,
    })
    expect(layersOver(hole)[0]?.box).toEqual({ x: 300, y: 400, width: 28, height: 28 })
  })
})
describe('a layer arriving over a page', () => {
  afterEach(() => vi.useRealTimers())
  const tick = () => new Promise<void>((go) => setTimeout(go, 0))
  test('is held unseen until the page has been cut round it, so no frame shows the page over it', async () => {
    document.body.innerHTML = '<main></main>'
    let placed: () => void = () => undefined
    const stop = watchArrivals(() => new Promise<void>((go) => (placed = go)))
    const menu = Object.assign(document.createElement('div'), { className: 'orden-layer' })
    document.querySelector('main')!.append(menu)
    await Promise.resolve()
    expect(menu.hasAttribute(HELD)).toBe(true)
    expect(document.getElementById(HELD)?.textContent).toContain('clip-path')
    placed()
    await tick()
    expect(menu.hasAttribute(HELD)).toBe(false)
    stop()
  })
  test('is held as it comes, and not again as it moves or changes while shown', async () => {
    document.body.innerHTML = '<main></main>'
    let placed: () => void = () => undefined
    const stop = watchArrivals(() => new Promise<void>((go) => (placed = go)))
    const ghost = Object.assign(document.createElement('div'), { className: 'ghost' })
    ghost.dataset.covers = ''
    Object.assign(ghost, { checkVisibility: () => !ghost.hidden })
    document.querySelector('main')!.append(ghost)
    await Promise.resolve()
    expect(ghost.hasAttribute(HELD)).toBe(true)
    placed()
    await tick()
    ghost.style.left = '40px'
    await Promise.resolve()
    expect(ghost.hasAttribute(HELD)).toBe(false)
    ghost.hidden = true
    await Promise.resolve()
    ghost.hidden = false
    await Promise.resolve()
    expect(ghost.hasAttribute(HELD)).toBe(true)
    placed()
    await tick()
    ghost.remove()
    await Promise.resolve()
    document.querySelector('main')!.append(ghost)
    await Promise.resolve()
    expect(ghost.hasAttribute(HELD)).toBe(true)
    placed()
    await tick()
    stop()
  })
  test('is shown at once when no page had to move for it', async () => {
    document.body.innerHTML = '<main></main>'
    const stop = watchArrivals(() => undefined)
    const menu = Object.assign(document.createElement('div'), { className: 'orden-layer' })
    document.querySelector('main')!.append(menu)
    await Promise.resolve()
    expect(menu.hasAttribute(HELD)).toBe(false)
    stop()
  })
  test('is never held longer than a page takes to answer at most', async () => {
    vi.useFakeTimers()
    document.body.innerHTML = '<main></main>'
    const stop = watchArrivals(() => new Promise<void>(() => undefined))
    const side = document.createElement('aside')
    document.querySelector('main')!.append(side)
    side.setAttribute('data-covers', '')
    await Promise.resolve()
    expect(side.hasAttribute(HELD)).toBe(true)
    await vi.advanceTimersByTimeAsync(HOLDS_AT_MOST)
    expect(side.hasAttribute(HELD)).toBe(false)
    stop()
  })
})
describe('a layer on the move', () => {
  afterEach(() => vi.unstubAllGlobals())
  test('keeps the page cut where it was too, until the app has drawn it where it is now', async () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (go: FrameRequestCallback) => frames.push(go))
    const frame = async () => {
      for (const go of frames.splice(0)) go(0)
      await Promise.resolve()
    }
    document.body.innerHTML = '<div class="hole"></div><div class="ghost" data-covers></div>'
    const hole = document.querySelector<HTMLElement>('.hole')!
    const ghost = document.querySelector('.ghost')!
    let x = 100
    ghost.getBoundingClientRect = () => ({ x, y: 50, width: 40, height: 40 }) as DOMRect
    expect(layersOver(hole)[0]?.box).toEqual({ x: 100, y: 50, width: 40, height: 40 })
    expect(moving(hole)).toBe(false)
    x = 160
    expect(layersOver(hole)[0]?.box).toEqual({ x: 100, y: 50, width: 100, height: 40 })
    await frame()
    expect(layersOver(hole)[0]?.box).toEqual({ x: 100, y: 50, width: 100, height: 40 })
    expect(moving(hole)).toBe(true)
    await frame()
    expect(layersOver(hole)[0]?.box).toEqual({ x: 160, y: 50, width: 40, height: 40 })
    expect(moving(hole)).toBe(false)
  })
})
describe('a window that moves every frame', () => {
  test('a style change on what holds a layer is not searched for one', () => {
    document.body.innerHTML = '<section class="board"><div class="orden-layer"></div></section>'
    const board = document.querySelector('section')!
    const looked = vi.spyOn(board, 'querySelector')
    const styled = {
      target: board,
      addedNodes: [] as unknown as NodeList,
      removedNodes: [] as unknown as NodeList,
      type: 'attributes' as const,
      attributeName: 'style',
      oldValue: null,
    }
    expect(bringsLayer(styled)).toBe(false)
    expect(looked).not.toHaveBeenCalled()
    expect(bringsLayer({ ...styled, attributeName: 'class' })).toBe(true)
    looked.mockRestore()
  })
  test('every page is told of a layer even when telling one of them breaks (lxorb/orden-issues#2193)', async () => {
    document.body.innerHTML = '<main></main>'
    let other = 0
    const broken = vi.fn()
    const stopOne = watchArrivals(() => {
      throw new Error('this page broke')
    })
    const stopOther = watchArrivals(() => (other += 1))
    window.addEventListener('error', broken)
    try {
      document.querySelector('main')!.append(Object.assign(document.createElement('div'), { className: 'orden-layer' }))
      await Promise.resolve()
      expect(other).toBe(1)
      expect(broken).toHaveBeenCalledTimes(1)
    } finally {
      window.removeEventListener('error', broken)
      stopOne()
      stopOther()
    }
  })
  test('while pages are held still, nothing that arrives is told', async () => {
    document.body.innerHTML = '<main></main>'
    let heard = 0
    const stop = watchArrivals(() => (heard += 1))
    hushArrivals(true)
    document.querySelector('main')!.append(Object.assign(document.createElement('div'), { className: 'orden-layer' }))
    await Promise.resolve()
    expect(heard).toBe(0)
    hushArrivals(false)
    document.querySelector('main')!.append(Object.assign(document.createElement('div'), { className: 'orden-bubble' }))
    await Promise.resolve()
    expect(heard).toBe(1)
    stop()
  })
})
