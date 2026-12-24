<script module lang="ts">
  import { spaceMoving } from '../../workspace/src/api'

  const { mayCarry, movingOf, moveToSpace, spacesFor } = await spaceMoving()
</script>

<script lang="ts">
  import { tick as laidOut, untrack } from 'svelte'
  import { chorded, layer, overlays, Cross, retried, quietly } from '../../ui-kit/src/api'
  import { resting as sprung, SHARE, land, spring, step } from '../../springs/src/api'
  import { stillness, keep, storedText } from '../../platform/src/api'
  import { zoomGlide } from '../../camera/src/api'
  import { trap } from '../../ui-controls/src/api'
  import { spaceSets, tabOverview, workspace } from '../../workspace/src/api'
  import { TabMark } from '../../marks/src/api'
  import { webPages, whenLoaded } from '@orden/contracts'
  import { isDraft, type Tab } from '../../documents/src/api'
  import { canWriteAt } from '../../sharing/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { type Frame, panesIn } from '../../panes/src/api'
  import { outlineOf } from './bubble'
  import {
    aimed,
    boxToCanvas,
    type Camera,
    flownToward,
    isDrag,
    lookingAt,
    type Pair,
    panned,
    pinched,
    showing,
    toCanvas,
    zoomedAt,
  } from './camera'
  import { cellAt } from './cells'
  import Cells from './Cells.svelte'
  import { sizeOf as faceSize } from './faces'
  import { faces } from './faces.svelte'
  import { drawn, Flight, type Laid, paneDrawn, type Pose } from './flight'
  import { readsBefore, roomFor, settled, stripLanding, stripPlace } from './free'
  import { forgetLater, holdLater, later, laterFirst, letLaterGo } from './later'
  import {
    around,
    type Box,
    fitOf,
    lay,
    least,
    paneSizes,
    type Point,
    seamPath,
    seamsAmong,
    type Size,
    type Slot,
    WIDEST,
  } from './layout'
  import { marked, shownBox, tabCopyOf } from './mirror'
  import { boundsOf, boxOutline, holds, middleOf, moved as shifted, type Outline } from './outline'
  import { inRows, meets, packed, pushedAside } from './pack'
  import { places, showsAllAtFirst } from './places.svelte'
  import { walk, wayOf } from './walk'
  import { atOnce, costOf, READ_SCALE, readsUp } from './warm'
  import WindowFace from './WindowFace.svelte'

  let phase = $state<'gone' | 'waiting' | 'flying' | 'still'>('gone')
  const shown = $derived(phase !== 'gone')
  const out = $derived(tabOverview.open)
  let width = $state(window.innerWidth)
  let height = $state(window.innerHeight)
  const MARGIN = 56
  const ROW = 60
  let barBottom = $state(0)
  const barOf = () =>
    Math.max(0, document.querySelector('header[data-chrome="top"]')?.getBoundingClientRect().bottom ?? 0)
  let panes = $state.raw<Record<string, Size>>({})
  interface AsWindow extends Laid {
    pane: string
    node: HTMLElement
  }
  let asWindows = $state.raw<Readonly<Record<string, AsWindow>>>({})
  let copies = $state.raw<Readonly<Record<string, HTMLElement>>>({})
  const screenRoom = $derived.by((): Box => {
    const y = (barBottom > 0 ? barBottom : ROW) + MARGIN / 2
    return { x: MARGIN, y, w: Math.max(width - 2 * MARGIN, 200), h: Math.max(height - y - MARGIN, 160) }
  })
  const roomAt = ({ x, y }: Point): Box => ({ x, y, w: screenRoom.w, h: screenRoom.h })
  const ORIGIN = { x: 0, y: 0 }
  const spaceKey = $derived(workspace.activeSpaceId ?? 'global')
  const placeOf = (key: string): Box => places.at(key) ?? places.at(spaceKey) ?? roomAt(ORIGIN)

  let camera = $state.raw<Camera>({ x: 0, y: 0, zoom: 1 })
  const NOBODY: readonly string[] = []
  let trip = $state.raw<{ goal: Camera; leaving: readonly string[] } | null>(null)
  const leaving = $derived(trip?.leaving ?? NOBODY)
  let readZoom = $state(1)
  let restZoom = $state(1)
  let unmoved = false
  const zoomer = zoomGlide<Point>({
    scale: () => camera.zoom,
    zoom: (at, by) => look(zoomedAt(camera, at, by)),
    still: stillness,
  })
  function look(next: Camera) {
    if (!out) return
    unmoved = false
    trip = null
    camera = next
  }
  const wholeOf = (cells: readonly { outline: Outline }[]): Camera =>
    lookingAt(around(cells.map(({ outline }) => boundsOf(outline))) ?? placeOf(spaceKey), screenRoom)
  function lookAtAll() {
    trip = null
    camera = wholeOf(cells)
    readZoom = restZoom = camera.zoom
  }
  function flyTo(goal: Camera, leaving = NOBODY) {
    if (!out) return
    zoomer.stop()
    restZoom = goal.zoom
    trip = stillness() ? null : { goal, leaving }
    if (trip) run()
    else camera = goal
  }
  const ZOOM_RESTS = 120
  $effect(() => {
    const { zoom } = camera
    if (trip || zoom === untrack(() => restZoom)) return
    const rest = setTimeout(() => (restZoom = zoom), stillness() ? 0 : ZOOM_RESTS)
    return () => clearTimeout(rest)
  })
  const unzoom = $derived(Math.max(1, 1 / restZoom))

  const NAMES_MOST = 2.5
  const SPACE_NAMES_MOST = 2
  const NAME_SIZE = 1.6
  const NAME_ROOM = 72
  const CAPTION_ROOM = 8 + 20 * NAMES_MOST
  const CELLS_APART = 4
  const captioned = ({ x, y, w, h }: Box): Box => ({ x, y, w, h: h + CAPTION_ROOM })
  function standIn(place: Box): Box {
    const w = (place.w * WIDEST) / 2
    const h = (w * place.h) / Math.max(place.w, 1)
    return { x: place.x + (place.w - w) / 2, y: place.y + (place.h - h) / 2, w, h }
  }
  const nameOf = (key: string) => workspace.spaces.find((space) => space.id === key)?.name ?? ''
  let nameFont = $state('')
  function fontOfNames(): string {
    const style = getComputedStyle(document.documentElement)
    const size = parseFloat(style.getPropertyValue('--text-base')) || 13
    const weight = style.getPropertyValue('--weight-strong').trim() || '600'
    return `${weight} ${size * NAME_SIZE}px ${getComputedStyle(document.body).fontFamily}`
  }
  const measurer = document.createElement('canvas').getContext('2d')
  function nameWide(key: string): number {
    if (!measurer || !nameFont) return nameOf(key).length * 13 * SPACE_NAMES_MOST
    measurer.font = nameFont
    return measurer.measureText(nameOf(key)).width * SPACE_NAMES_MOST
  }
  const outlineFor = (key: string, inside: readonly Box[], place: Box): Outline =>
    outlineOf(inside.length ? inside.map(captioned) : [standIn(place)], NAME_ROOM, nameWide(key))

  const ALL = 'orden:overview-spaces'
  let all = $state(showsAllAtFirst(storedText(ALL)))
  let bubblesSeen = $state(untrack(() => all))
  const SCOPE_MS = 420
  let sets = $state.raw<{ frameOf: (key: string) => Frame | null } | null>(null)
  $effect(() => {
    if (shown && !sets) return whenLoaded(spaceSets, (one) => (sets = one.sets))
  })
  const frameOf = (key: string): Frame | null =>
    key === spaceKey ? workspace.panes.frame : (sets?.frameOf(key) ?? null)
  const shownKeys = $derived.by(() => {
    const others = sets && workspace.activeSpaceId ? workspace.shownSpaces.map((one) => one.id) : []
    const drawn = others.filter((key) => key !== spaceKey && (all || leaving.includes(key)) && sets?.frameOf(key))
    return [spaceKey, ...drawn]
  })
  const frames = $derived(
    shownKeys.flatMap((key) => {
      const frame = frameOf(key)
      return frame ? [{ key, frame }] : []
    }),
  )
  const byId = $derived(new Map(workspace.tabs.map((tab) => [tab.id, tab])))
  const onStrip = (id: string) => !byId.get(id)?.essential
  const laidSizes = $derived(
    new Map(frames.flatMap(({ frame }) => [...paneSizes(frame, { w: width, h: Math.max(1, height - barBottom) })])),
  )
  const seen = (box: Size | null | undefined): box is Size => !!box && box.w > 0 && box.h > 0
  function sizeOf(paneId: string): Size | null {
    const kept = panes[paneId]
    if (seen(kept)) return kept
    const measured = shownBox(paneId)
    const box = measured && { w: measured.width, h: measured.height }
    return seen(box) ? box : (laidSizes.get(paneId) ?? null)
  }
  const frontOf = $derived(
    new Map(frames.flatMap(({ frame }) => panesIn(frame).map((pane) => [pane.id, pane.activeTabId] as const))),
  )
  function tabsOf(paneId: string): string[] {
    const strip = workspace.tabsIn(paneId).map((tab) => tab.id)
    const front = frontOf.get(paneId)
    if (!front || strip.includes(front) || byId.get(front)?.paneId !== paneId) return strip
    return [front, ...strip]
  }
  const laying = { tabsOf, sizeOf }
  const scale = $derived(least(frames.map(({ frame }) => fitOf(frame, roomAt(ORIGIN), laying))))
  const grids = $derived(
    frames.map(({ key, frame }) => ({ key, frame, slots: lay(frame, placeOf(key), laying, scale) })),
  )
  const resting = $derived.by(() => {
    const put = places.windows
    const lying = grids.flatMap((one) =>
      one.slots.map((slot) => ({ ...slot, x: put[slot.id]?.x ?? slot.x, y: put[slot.id]?.y ?? slot.y })),
    )
    return settled(lying, new Set(Object.keys(put)))
  })

  interface Press {
    kind: 'press'
    pointer: number
    id: string
    x: number
    y: number
  }
  interface Drag {
    kind: 'drag'
    pointer: number
    id: string
    grip: Point
    at: Point
    group: readonly (Size & { id: string; dx: number; dy: number })[]
    ids: ReadonlySet<string>
    from: string
    goes: readonly string[]
    landing: string | null
  }
  interface Carry {
    kind: 'space'
    pointer: number
    key: string
    x: number
    y: number
    aside: Readonly<Record<string, Point>> | null
  }
  interface Floor {
    kind: 'floor'
    fingers: readonly (Point & { pointer: number })[]
    moving: boolean
  }
  const FREE = { kind: 'free', dropped: false } as const
  const DROPPED = { kind: 'free', dropped: true } as const
  let hand = $state.raw<typeof FREE | typeof DROPPED | Press | Drag | Carry | Floor>(FREE)
  const held = $derived(hand.kind === 'drag' ? hand : null)
  const NONE: ReadonlySet<string> = new Set()
  const heldIds = $derived(held?.ids ?? NONE)
  const heldBoxes = $derived(
    new Map(held?.group.map(({ id, dx, dy, w, h }) => [id, { x: held.at.x + dx, y: held.at.y + dy, w, h }])),
  )
  const NOWHERE: Readonly<Record<string, Point>> = {}
  const aside = $derived((hand.kind === 'space' ? hand.aside : null) ?? NOWHERE)
  let chosen = $state<readonly string[]>([])
  const landing = $derived(held?.landing ?? null)
  const cellOf = $derived(
    new Map([
      ...grids.flatMap(({ key, slots }) => slots.map((slot) => [slot.id, key] as const)),
      ...(landing ? [...heldIds].map((id) => [id, landing] as const) : []),
    ]),
  )
  const cells = $derived(
    grids.map(({ key, slots }) => {
      const inside = resting.filter((slot) => cellOf.get(slot.id) === key && !heldIds.has(slot.id))
      const taken = resting.filter((slot) => heldIds.has(slot.id) && slots.some((own) => own.id === slot.id))
      const lying = around(inside) ?? around(taken)
      const place = placeOf(key)
      return { key, box: lying ? captioned(lying) : standIn(place), outline: outlineFor(key, inside, place) }
    }),
  )
  const slots = $derived.by((): Slot[] => {
    const key = held && cellOf.get(held.id)
    const made = held ? roomFor(resting, heldBoxes, (one) => cellOf.get(one) === key) : resting
    return made.map((slot) => {
      const by = aside[cellOf.get(slot.id) ?? '']
      return by ? { ...slot, x: slot.x + by.x, y: slot.y + by.y } : slot
    })
  })
  const slotOf = $derived(new Map(slots.map((slot) => [slot.id, slot])))
  const seams = $derived(
    grids.flatMap(({ key, frame }) =>
      seamsAmong(
        frame,
        slots.filter((slot) => cellOf.get(slot.id) === key && !heldIds.has(slot.id)),
      ),
    ),
  )
  const windows = $derived(
    slots.flatMap((slot) => {
      const tab = byId.get(slot.id)
      return tab ? [{ slot, tab }] : []
    }),
  )
  const cellsShown = $derived(
    all || leaving.length
      ? cells.map(({ key }) => ({ key, name: nameOf(key), tint: workspace.tintFor(key), on: key === spaceKey }))
      : [],
  )

  function outlineAlone(key: string): Outline | null {
    const frame = frameOf(key)
    return frame && outlineFor(key, lay(frame, roomAt(ORIGIN), laying, scale), roomAt(ORIGIN))
  }
  function placeNew(keys: readonly string[]) {
    const fresh = keys.flatMap((key) => {
      const outline = places.at(key) ? null : outlineAlone(key)
      return outline ? [{ key, outline }] : []
    })
    if (!fresh.length) return
    const taken = Object.entries(places.every()).map(
      ([key, place]) => cells.find((one) => one.key === key)?.outline ?? boxOutline(place),
    )
    const whole = around(taken.map(boundsOf)) ?? roomAt(ORIGIN)
    const middle = { x: whole.x + whole.w / 2, y: whole.y + whole.h / 2 }
    const spots = packed(fresh, CELLS_APART, taken, middle, screenRoom.w / screenRoom.h)
    places.arrange(Object.fromEntries(Object.entries(spots).map(([key, spot]) => [key, roomAt(spot)])))
  }
  function sortedPlaces(keys: readonly string[]): Record<string, Box> {
    const rank = (key: string) => workspace.shownSpaces.findIndex((space) => space.id === key)
    const boxes = [...keys]
      .sort((a, b) => rank(a) - rank(b))
      .flatMap((key) => {
        const outline = outlineAlone(key)
        return outline ? [{ key, ...boundsOf(outline) }] : []
      })
    const spots = inRows(boxes, CELLS_APART, screenRoom)
    return Object.fromEntries(
      boxes.map(({ key, x, y }, i) => [key, roomAt({ x: (spots[i]?.x ?? 0) - x, y: (spots[i]?.y ?? 0) - y })]),
    )
  }
  function arrange(keys: readonly string[]) {
    if (places.byHand) placeNew(keys)
    else places.tidy(sortedPlaces(keys))
  }
  function tidy() {
    places.tidy(sortedPlaces(shownKeys))
    const goal = wholeOf(cells)
    readZoom = goal.zoom
    flyTo(goal)
  }
  async function showAll(on: boolean) {
    keep(ALL, on ? 'all' : 'this')
    unmoved = false
    if (on) {
      all = true
      await laidOut()
      requestAnimationFrame(() => (bubblesSeen = true))
      flyTo(wholeOf(cells))
      return
    }
    const others = cells.filter((one) => one.key !== spaceKey).map((one) => one.key)
    flyTo(wholeOf(cells.filter((one) => one.key === spaceKey)), others)
    all = false
    bubblesSeen = false
  }
  $effect(() => {
    const keys = shownKeys
    untrack(() => {
      const before = shown ? places.at(spaceKey) : null
      if (shown || places.byHand) arrange(keys)
      if (places.byHand) partSpaces(spaceKey)
      const after = places.at(spaceKey)
      if (before && after) {
        const [dx, dy] = [before.x - after.x, before.y - after.y]
        const shift = ([key, box]: [string, Box]) => [key, { ...box, x: box.x + dx, y: box.y + dy }] as const
        if (dx || dy) places.arrange(Object.fromEntries(Object.entries(places.every()).map(shift)))
      }
      if (unmoved && shown && out) lookAtAll()
    })
  })
  $effect(() => {
    if (spaceKey) untrack(() => shown && out && lookAtAll())
  })
  function partSpaces(key: string, gives = false) {
    const own = cells.find((one) => one.key === key)
    if (!own) return
    const rank = (one: { key: string; outline: Outline }) => {
      if (one.key === key) return gives ? 3 : 0
      return meets(one.outline, own.outline, CELLS_APART) ? 2 : 1
    }
    const taken: Outline[] = []
    for (const one of [...cells].sort((a, b) => rank(a) - rank(b))) {
      const meeting = taken.some((other) => meets(other, one.outline, CELLS_APART))
      const by = meeting ? packed([one], CELLS_APART, taken, middleOf(one.outline))[one.key] : null
      if (by) shiftSpace(one.key, by)
      taken.push(by ? shifted(one.outline, by.x, by.y) : one.outline)
    }
  }
  function shiftSpace(key: string, { x, y }: Point) {
    const own = resting.filter((one) => cellOf.get(one.id) === key)
    places.keepWindows(
      Object.fromEntries(own.map((one) => [one.id, { ...one, x: one.x + x, y: one.y + y }])),
      workspace.tabs,
    )
    const place = places.at(key)
    if (place) places.moved({ [key]: { ...place, x: place.x + x, y: place.y + y } })
  }

  function faceOf(slot: Slot, tab: Tab): Size {
    const by = readZoom / READ_SCALE
    if (readsUp(tab)) return { w: slot.w * by, h: slot.h * by }
    const pane = panes[slot.paneId]
    const w = seen(pane) ? pane.w : slot.w * 3
    return { w, h: w * (slot.h / slot.w) }
  }
  type Part = 'window' | 'face' | 'chip' | 'ring' | 'caption' | 'closer' | 'rider'
  interface Card {
    nodes: Partial<Record<Part, HTMLElement | undefined>>
    flight: Flight | null
    home: Pose | null
    rider: { dx: number; dy: number; width: number } | null
    arrived: boolean
  }
  const UNSEEN = { flight: null, home: null, rider: null, arrived: false }
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- written once a frame, never rendered
  const cards = new Map<string, Card>()
  function part(node: HTMLElement, [id, name]: [string, Part]) {
    const card = cards.get(id) ?? { nodes: {}, ...UNSEEN }
    cards.set(id, card)
    card.nodes[name] = node
    if (name === 'window' && id === at) node.focus({ preventScroll: true })
    paint(id)
    return {
      destroy() {
        if (name === 'window' && cards.get(id) === card) cards.delete(id)
        else if (card.nodes[name] === node) card.nodes[name] = undefined
      },
    }
  }
  const holding = (node: HTMLElement, copy: HTMLElement) => node.replaceChildren(copy)
  function insideOf(key: string): Box[] {
    const own = slots.filter((slot) => cellOf.get(slot.id) === key)
    if (own.length)
      return own
        .filter((slot) => !heldIds.has(slot.id))
        .map((slot) => {
          const card = cards.get(slot.id)
          return captioned((card?.arrived ? card.flight?.pose : null) ?? slot)
        })
    const { x, y, ...size } = standIn(placeOf(key))
    const by = aside[key] ?? ORIGIN
    return [{ x: x + by.x, y: y + by.y, ...size }]
  }
  function pushedNow(): { key: string; boxes: Box[] } | null {
    if (!held) return null
    const boxes = [...held.ids].flatMap((id) => cards.get(id)?.flight?.pose ?? []).map(captioned)
    return { key: held.landing ?? held.from, boxes }
  }
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read before the overview is drawn, never rendered
  const stripRead = new Map<string, DOMRect>()
  function stripBox(id: string): DOMRect | null {
    const box = phase === 'waiting' ? stripRead.get(id) : marked('box', id)?.getBoundingClientRect()
    return box && box.width > 0 ? box : null
  }
  const belowHead = ({ box, head }: Laid) => new DOMRect(box.x, box.y + head, box.width, box.height - head)
  const onCanvas = ({ x, y, width: w, height: h }: DOMRect, tab: number): Pose => ({
    ...boxToCanvas(camera, { x, y, w, h }),
    tab,
    alpha: 1,
  })
  const lying = ({ x, y, w, h }: Slot, alpha = 1): Pose => ({ x, y, w, h, tab: 0, alpha })
  function lifted({ x, y, w, h }: Slot): Pose {
    const less = 0.9
    return { x: x + (w * (1 - less)) / 2, y: y + (h * (1 - less)) / 2, w: w * less, h: h * less, tab: 0, alpha: 0 }
  }
  function homeOf(tab: Tab, slot: Slot): Pick<Card, 'home' | 'rider'> {
    const chip = stripBox(tab.id)
    if (workspace.panes.at(tab.paneId)?.activeTabId === tab.id) {
      const one = asWindows[tab.id]
      const box = one ? belowHead(one) : shownBox(tab.paneId)
      if (box && box.width > 0) {
        const rider = chip && { dx: chip.x - box.x, dy: chip.y - box.y, width: box.width }
        return { home: onCanvas(box, 0), rider }
      }
    }
    const near = chip && chip.right > 0 && chip.left < width
    return { home: near ? onCanvas(chip, 1) : lifted(slot), rider: null }
  }

  let at = $state<string | null>(null)
  const LONGEST_FRAME = 1 / 30
  const STANDS = 100
  let standsBy = 0
  let frameAsked = 0
  let last = 0
  const opening = spring(0, SHARE)
  let bubbles = $state<{ wake: () => void }>()
  function run() {
    if (stillness()) {
      cancelAnimationFrame(frameAsked)
      tick(performance.now())
    } else if (!frameAsked) {
      last = performance.now()
      frameAsked = requestAnimationFrame(tick)
    }
  }
  function tick(now: number) {
    frameAsked = 0
    bubbles?.wake()
    const still = stillness()
    const seconds = phase === 'waiting' ? 0 : Math.min(Math.max(0, (now - last) / 1000), LONGEST_FRAME)
    last = now
    if (phase === 'waiting') {
      if (!still && now < standsBy) {
        frameAsked = requestAnimationFrame(tick)
        return
      }
      begin()
    }
    opening.to = out ? 1 : 0
    if (still) land(opening)
    else step(opening, seconds)
    dress(opening.at)
    const flying = trip
    if (trip) {
      camera = flownToward(camera, trip.goal, seconds)
      if (camera === trip.goal) trip = null
    }
    let moving = trip !== null || !sprung(opening)
    for (const [id, card] of cards) {
      if (!card.flight) continue
      if (still) card.flight.land()
      if (!card.flight.step(seconds)) moving = true
      else if (out) card.arrived = true
      if (!flying) paint(id)
    }
    awayFromStrip()
    if (moving) {
      frameAsked = requestAnimationFrame(tick)
      return
    }
    if (phase === 'flying') phase = 'still'
    for (const [id, one] of Object.entries(asWindows)) if (!cards.has(id)) putBack(one.node)
    if (!out) gone()
  }
  function begin() {
    letLaterGo()
    phase = 'flying'
    document.documentElement.dataset.overview = 'slide'
    dimmed = [
      ...document.querySelectorAll<HTMLElement>(
        "header[data-chrome='top'] :is(button, [role='button']), [data-side-toggle], [data-pane]:has(> .card > .here)",
      ),
    ]
    slides = [...document.querySelectorAll<HTMLElement>("[data-chrome='start'], [data-chrome='end']")]
    bar = document.querySelector<HTMLElement>("header[data-chrome='top']")
  }
  let canvasNode = $state<HTMLElement>()
  let top = $state<HTMLElement>()
  let under = $state<HTMLElement>()
  let blank = $state<HTMLElement>()
  let bar: HTMLElement | null = null
  let dimmed: HTMLElement[] = []
  let slides: HTMLElement[] = []
  function dress(at: number | null) {
    const open = at === null ? null : Math.round(at * 1000) / 1000
    const value = open === null ? null : String(open)
    for (const one of dimmed) one.style.setProperty('--overview-open', value)
    for (const one of slides) {
      const way = one.dataset.chrome === 'end' ? 100 : -100
      one.style.setProperty('translate', open === null ? null : `${way * open}% 0`)
    }
    bar?.style.setProperty('--overview-bar', value)
    if (open === null || value === null) return
    if (under) under.style.opacity = value
    if (blank) blank.style.opacity = value
    if (!top) return
    top.style.opacity = value
    top.style.translate = `-50% calc(-50% + ${(1 - open) * -8}px)`
  }
  const NEAR = 14
  const offBy = (a: Box, b: Box) =>
    Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.w - b.w) + Math.abs(a.h - b.h)
  function awayOf({ home, flight }: Card): number {
    if (phase === 'waiting') return 0
    if (out || !home || !flight || home.alpha < 0.5) return 1
    return Math.min(1, (offBy(flight.pose, home) * camera.zoom) / NEAR)
  }
  function awayFromStrip() {
    const away = [...cards].filter(([, card]) => awayOf(card) >= 1)
    const bare = away.flatMap(([id, { home }]) => {
      const pane = byId.get(id)?.paneId
      return pane && home && home.alpha > 0.5 && home.tab < 0.5 && !movesAsWindow(id) ? [pane] : []
    })
    const ids = away.map(([id]) => id)
    if (ids.join(' ') !== tabOverview.out.join(' ')) tabOverview.out = ids
    if (bare.join(' ') !== tabOverview.lifted.join(' ')) tabOverview.lifted = bare
  }
  let corner = 0
  const CAPTION_NEAR = 60
  const CLOSER_NEAR = 0.5
  function paint(id: string) {
    const card = cards.get(id)
    const slot = slotOf.get(id)
    if (!card?.flight || !slot) return
    const { window: frame, face, chip, ring, caption, closer } = card.nodes
    if (!frame || !face || !chip || !ring) return
    const { pose } = card.flight
    const styles = drawn(pose, slot, corner, camera)
    const away = awayOf(card)
    Object.assign(frame.style, styles.window, { opacity: String(Number(styles.window.opacity) * away) })
    Object.assign(face.style, styles.face)
    Object.assign(chip.style, styles.chip)
    const tab = byId.get(id)
    const lift = opening.at
    if (tab && movesAsWindow(id) && readsUp(tab)) face.style.opacity = String(Number(styles.face.opacity) * lift)
    frame.style.boxShadow = heldIds.has(id) ? '' : `0 ${24 * lift}px ${64 * lift}px ${-12 * lift}px rgb(0 0 0 / 0.26)`
    ring.style.setProperty('--overview-open', String(lift))
    ring.style.setProperty('--flight-x', String(slot.w / Math.max(pose.w, 1)))
    ring.style.setProperty('--flight-y', String(slot.h / Math.max(pose.h, 1)))
    paintRider(card, pose, slot, away)
    if (phase !== 'waiting') movePane(id, pose)
    const near = Math.max(0, 1 - offBy(pose, slot) / CAPTION_NEAR) * Math.max(0, 1 - pose.tab * 3) * pose.alpha
    if (caption) caption.style.opacity = String(near)
    if (!closer) return
    const cornerY = camera.y + slot.y * camera.zoom
    closer.style.setProperty('--near', String(near))
    closer.style.translate = `${camera.x + (slot.x + slot.w) * camera.zoom}px ${cornerY}px`
    closer.style.visibility = cornerY < barBottom ? 'hidden' : ''
    closer.classList.toggle('is-away', near < CLOSER_NEAR)
  }
  function paintRider({ nodes, rider, home }: Card, pose: Pose, slot: Slot, away: number) {
    const node = nodes.rider
    if (!node) return
    if (!rider || !home) {
      node.style.opacity = '0'
      return
    }
    const by = (pose.w * camera.zoom) / Math.max(rider.width, 1)
    const x = camera.x + pose.x * camera.zoom + rider.dx * by
    const y = camera.y + pose.y * camera.zoom + rider.dy * by
    const span = home.w - slot.w
    const down = Math.abs(span) > 1 ? (home.w - pose.w) / span : opening.at
    node.style.transform = `translate(${x}px, ${y}px) scale(${by})`
    node.style.opacity = String(Math.min(1, Math.max(0, 1 - down / 0.6)) * pose.alpha * away)
  }
  function movesAsWindow(id: string): boolean {
    const pane = byId.get(id)?.paneId
    return id in asWindows && !!pane && workspace.panes.at(pane)?.activeTabId === id
  }
  function stackOf(id: string): string {
    if (heldIds.has(id)) return 'calc(var(--z-bar) - 1)'
    return id === workspace.activeTabId ? 'var(--z-float)' : 'var(--z-popover)'
  }
  function movePane(id: string, pose: Pose) {
    const one = asWindows[id]
    if (!one) return
    if (!movesAsWindow(id)) return putBack(one.node)
    Object.assign(one.node.style, paneDrawn(pose, camera, one, corner, opening.at), {
      transformOrigin: '0 0',
      zIndex: stackOf(id),
      pointerEvents: 'none',
    })
  }
  const PANE_STYLES = ['transform', 'transform-origin', 'clip-path', 'opacity', 'z-index', 'pointer-events']
  function putBack(node: HTMLElement) {
    for (const name of PANE_STYLES) node.style.removeProperty(name)
  }
  $effect(() => {
    if (camera.zoom > 0) untrack(() => [...cards.keys()].forEach(paint))
  })
  function frontsNow(): string[] {
    const moved: string[] = []
    const now = Object.entries(asWindows).map(([id, one]) => {
      const front = workspace.panes.at(one.pane)?.activeTabId
      if (!front || front === id || front in asWindows || !cards.has(front)) return [id, one] as const
      moved.push(id, front)
      return [front, one] as const
    })
    if (moved.length) asWindows = Object.fromEntries(now)
    return moved
  }
  function aim(windows: readonly { slot: Slot; tab: Tab }[], open: boolean) {
    const fronts = frontsNow()
    for (const { slot, tab } of windows) {
      const card = cards.get(tab.id)
      if (!card) continue
      if (!card.flight) {
        if (open) Object.assign(card, homeOf(tab, slot))
        card.flight = new Flight(card.home ?? lying(slot))
        paint(tab.id)
      }
      if (heldIds.has(tab.id)) continue
      const key = cellOf.get(tab.id) ?? ''
      if (!open) Object.assign(card, homeOf(tab, slot))
      const to = open ? lying(slot, leaving.includes(key) ? 0 : 1) : card.home
      if (to) card.flight.aim(to, camera.zoom)
      if (open && aside[key]) card.flight.land()
    }
    fronts.forEach(paint)
    run()
  }
  $effect(() => {
    const to = out
    untrack(() => {
      if (to) enter()
      else if (shown) leave()
    })
  })
  $effect(() => {
    if (!shown || !top) return
    const [now, open] = [windows, out]
    untrack(() => aim(now, open))
    queueMicrotask(keysLost)
  })

  let extras = $state(0)
  let faced = $state(0)
  function deckOne() {
    extras = extras + 1 < windows.length ? extras + 1 : Infinity
    if (extras < Infinity) laterFirst(deckOne)
  }
  const stageSize = $derived.by(() => {
    const [widest] = Object.values(panes)
      .filter(seen)
      .sort((a, b) => b.w * b.h - a.w * a.h)
    return { w: Math.round(widest?.w ?? 1200), h: Math.round(widest?.h ?? 800) }
  })
  function copyTab(id: string, inherited: Map<Element, string>) {
    const copy = tabCopyOf(id, inherited)
    if (copy) copies = { ...copies, [id]: copy }
  }
  function framed(pane: string): AsWindow | null {
    const node = marked('pane', pane)
    const box = node?.getBoundingClientRect()
    if (!node || !box || box.width <= 0 || box.height <= 0) return null
    const style = getComputedStyle(node)
    const of = (one: string) => parseFloat(one) || 0
    return {
      pane,
      node,
      box,
      head: node.querySelector(':scope > .head')?.getBoundingClientRect().height ?? 0,
      corners: [
        of(style.borderTopLeftRadius),
        of(style.borderTopRightRadius),
        of(style.borderBottomRightRadius),
        of(style.borderBottomLeftRadius),
      ],
    }
  }
  function enter() {
    if (phase === 'still') phase = 'flying'
    if (phase !== 'gone') return
    holdLater()
    const stands = webPages().holdStill()
    standsBy = stands ? performance.now() + STANDS : 0
    void stands?.finally(() => (standsBy = 0))
    corner = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--card-radius')) || 0
    barBottom = barOf()
    nameFont = fontOfNames()
    stripRead.clear()
    for (const { id } of workspace.tabs) {
      const box = marked('box', id)?.getBoundingClientRect()
      if (box) stripRead.set(id, box)
    }
    places.recall(workspace.tabs)
    void faces.read()
    panes = Object.fromEntries(
      workspace.panes.all.flatMap(({ id }) => {
        const box = shownBox(id)
        return box ? [[id, { w: box.width, h: box.height }]] : []
      }),
    )
    arrange(shownKeys)
    lookAtAll()
    unmoved = true
    later(deckOne)
    const moving: Record<string, AsWindow> = {}
    for (const { id, activeTabId } of workspace.panes.all) {
      const tab = byId.get(activeTabId ?? '')
      const one = tab && framed(id)
      if (!one) continue
      moving[tab.id] = one
      later(() => faces.take(id, tab, belowHead(one)))
    }
    asWindows = moving
    faced = atOnce(
      windows.map(({ tab }) => {
        const face = faces.of(tab.id)
        return moving[tab.id] && !readsUp(tab) ? 0 : costOf(tab, face ? faceSize(face) : 0)
      }),
    )
    const inherited = new Map<Element, string>()
    for (const { id } of workspace.tabs)
      if (moving[id]) copyTab(id, inherited)
      else later(() => copyTab(id, inherited))
    at = workspace.activeTabId
    phase = 'waiting'
  }
  function leave() {
    if (phase === 'still') phase = 'flying'
    zoomer.stop()
    trip = null
    hand = FREE
    chosen = []
    picked = null
    for (const card of cards.values()) card.arrived = false
  }
  function gone() {
    cancelAnimationFrame(frameAsked)
    frameAsked = 0
    forgetLater()
    over = null
    extras = 0
    faced = 0
    phase = 'gone'
    for (const card of cards.values()) Object.assign(card, UNSEEN)
    for (const { node } of Object.values(asWindows)) putBack(node)
    asWindows = {}
    copies = {}
    tabOverview.out = []
    tabOverview.lifted = []
    delete document.documentElement.dataset.overview
    void webPages().letGo()
    dress(null)
    bar = null
    dimmed = []
    slides = []
  }
  $effect(() => () => {
    if (phase !== 'gone') gone()
  })
  const close = () => (tabOverview.open = false)
  let layers = 0
  $effect(() => {
    if (!shown || !out) return
    const shut = layer(true, close)
    layers = overlays.depth
    return shut
  })
  const keysAreHere = () => shown && out && overlays.depth <= layers
  const holdKeys = () => (cards.get(at ?? '')?.nodes.window ?? canvasNode)?.focus({ preventScroll: true })
  function keysLost() {
    if (keysAreHere() && (document.activeElement ?? document.body) === document.body) holdKeys()
  }
  function keptFromBehind({ target }: FocusEvent) {
    if (!keysAreHere() || !(target instanceof Element) || !target.closest('[data-region]')) return
    if (!target.closest('[data-notices], [role="dialog"], [role="alertdialog"]')) holdKeys()
  }

  let picked: Tab | null = null
  async function open(tab: Tab) {
    picked = tab
    if (workspace.panes.at(tab.paneId)) workspace.activate(tab.id)
    else await (await spaceSets()).sets.reveal(tab.id)
    if (picked === tab) close()
  }
  function clicked(event: MouseEvent, tab: Tab) {
    if (hand.kind === 'free' && hand.dropped) hand = FREE
    else if (!event.ctrlKey && !event.metaKey) void open(tab)
    else chosen = chosen.includes(tab.id) ? chosen.filter((one) => one !== tab.id) : [...chosen, tab.id]
  }
  const pointOf = (event: MouseEvent): Point => ({ x: event.clientX, y: event.clientY })
  function mayTake(pointer: number): boolean {
    if (hand.kind === 'floor') return hand.fingers.every((one) => one.pointer === pointer)
    return hand.kind === 'free' || hand.kind === 'press' || hand.pointer === pointer
  }
  function pressed(event: PointerEvent, id: string) {
    if (event.button !== 0 || !out || !mayTake(event.pointerId)) return
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    hand = { kind: 'press', pointer: event.pointerId, id, ...pointOf(event) }
    event.stopPropagation()
  }
  function grounded(event: PointerEvent) {
    if (!(event.target instanceof Element) || !event.target.closest('.floor')) return
    const finger = { pointer: event.pointerId, ...pointOf(event) }
    if (!mayTake(event.pointerId) && hand.kind !== 'floor') return
    const fingers = hand.kind === 'floor' ? hand.fingers.filter((one) => one.pointer !== event.pointerId) : []
    const key = out && event.button === 0 && !fingers.length ? bubbleAt(event) : null
    look(camera)
    event.target.setPointerCapture(event.pointerId)
    hand = key
      ? { kind: 'space', key, aside: null, ...finger }
      : { kind: 'floor', fingers: [...fingers, finger], moving: fingers.length > 0 }
  }
  function moved(event: PointerEvent) {
    if (hand.kind === 'free') over = bubbleAt(event)
    else if (hand.kind === 'floor') pan(event, hand)
    else if (hand.pointer !== event.pointerId) return
    else if (hand.kind === 'space') carried(event, hand)
    else if (hand.kind === 'drag') dragged(event, hand)
    else if (isDrag(event.clientX - hand.x, event.clientY - hand.y)) {
      const taken = grabbed(hand)
      if (taken) dragged(event, taken)
    }
  }
  function letGo(event: PointerEvent) {
    const was = hand
    const down = event.type === 'pointerup'
    if (was.kind === 'floor') {
      const fingers = was.fingers.filter((one) => one.pointer !== event.pointerId)
      if (fingers.length === was.fingers.length) return
      hand = fingers.length ? { ...was, fingers } : FREE
      if (down && !fingers.length && !was.moving) close()
    } else if (was.kind !== 'free' && was.pointer === event.pointerId) {
      const lying = slots
      hand = down && was.kind === 'drag' ? DROPPED : FREE
      if (down && was.kind === 'drag') setDown(was, lying)
      if (down && was.kind === 'space') setSpaceDown(was)
    }
  }
  function pan(event: PointerEvent, { fingers, moving }: Floor) {
    const was = fingers.find((one) => one.pointer === event.pointerId)
    if (!was) return
    const now = { pointer: was.pointer, ...pointOf(event) }
    const [dx, dy] = [now.x - was.x, now.y - was.y]
    const next = fingers.map((one) => (one === was ? now : one))
    const pairOf = ([a, b]: typeof fingers): Pair | null => (a && b ? [a, b] : null)
    const [before, after] = fingers.length === 2 ? [pairOf(fingers), pairOf(next)] : [null, null]
    if (before && after) look(pinched(camera, before, after))
    else if (moving || isDrag(dx, dy)) look(panned(camera, dx, dy))
    else return
    hand = { kind: 'floor', fingers: next, moving: true }
  }
  function grabbed({ pointer, id, x, y }: Press): Drag | null {
    const own = resting.find((one) => one.id === id)
    const pose = cards.get(id)?.flight?.pose
    if (!own || !pose) return null
    if (!chosen.includes(id)) chosen = []
    const ids = [id, ...chosen.filter((one) => one !== id)]
    const lying = ids.flatMap((one) => resting.find((slot) => slot.id === one) ?? [])
    const tabs = lying.flatMap((one) => byId.get(one.id) ?? [])
    const from = cellOf.get(id) ?? spaceKey
    const goes =
      tabs.length && lying.every((one) => cellOf.get(one.id) === from && onStrip(one.id))
        ? spacesFor(
            tabs.map((tab) => ({ ...movingOf(tab), at: workspace.spaceOfTab(tab) })),
            workspace,
            canWriteAt,
            mayCarry,
          ).map((one) => one.id)
        : []
    const point = toCanvas(camera, { x, y })
    at = id
    return {
      kind: 'drag',
      pointer,
      id,
      grip: {
        x: ((point.x - pose.x) / Math.max(pose.w, 1)) * own.w,
        y: ((point.y - pose.y) / Math.max(pose.h, 1)) * own.h,
      },
      at: own,
      group: lying.map((one) => ({ id: one.id, dx: one.x - own.x, dy: one.y - own.y, w: one.w, h: one.h })),
      ids: new Set(lying.map((one) => one.id)),
      from,
      goes,
      landing: null,
    }
  }
  function dragged(event: PointerEvent, was: Drag) {
    const point = toCanvas(camera, pointOf(event))
    const { from, goes } = was
    const now = was.landing ?? from
    const open = cells.filter((one) => one.key === from || goes.includes(one.key))
    const cell = all ? cellAt(open, now, point.x, point.y, camera.zoom) : from
    const at = { x: point.x - was.grip.x, y: point.y - was.grip.y }
    hand = { ...was, at, landing: cell === from ? null : cell }
    for (const [id, box] of heldBoxes) {
      cards.get(id)?.flight?.hold(box)
      paint(id)
    }
    run()
  }
  function setDown({ id, ids, from, landing }: Drag, lying: readonly Slot[]) {
    const stay = landing ? lying.filter((one) => !ids.has(one.id)) : lying
    places.keepWindows(Object.fromEntries(stay.map((one) => [one.id, one])), workspace.tabs)
    if (landing) return void carry([...ids], landing)
    const own = lying.filter((one) => cellOf.get(one.id) === spaceKey && onStrip(one.id))
    const group = own.filter((one) => ids.has(one.id)).sort(readsBefore)
    const box = own.find((one) => one.id === id)
    const strip = box && group.length === ids.size ? stripLanding(own, id, box) : null
    if (strip) for (const one of group) drop(one.id, strip.paneId, strip.before)
    partSpaces(from)
  }
  async function carry(ids: readonly string[], into: string) {
    const went = await moveToSpace(ids, into)
    if (went !== null) for (const id of ids) places.forgetWindow(id, workspace.tabs)
  }
  function drop(id: string, paneId: string, before: string | null) {
    const strip = workspace.tabsIn(paneId).map((tab) => tab.id)
    const into = stripPlace(strip, id, before)
    if (into === null) return
    const fronts = workspace.panes.all.map((one) => [one.id, one.activeTabId] as const)
    const working = workspace.activeTabId
    workspace.moveTab(id, paneId, into)
    const paneOf = (tab: string | null) => workspace.tabs.find((one) => one.id === tab)?.paneId
    for (const [pane, front] of fronts) if (front && paneOf(front) === pane) workspace.panes.activate(pane, front)
    if (working && paneOf(working)) workspace.activate(working)
  }
  let over = $state<string | null>(null)
  function bubbleAt(event: MouseEvent): string | null {
    const { x, y } = toCanvas(camera, pointOf(event))
    return all ? (cells.find(({ outline }) => holds(outline, x, y))?.key ?? null) : null
  }
  function carried(event: PointerEvent, was: Carry) {
    const [dx, dy] = [event.clientX - was.x, event.clientY - was.y]
    const own = cells.find((one) => one.key === was.key)
    if (!own || (!was.aside && !isDrag(dx, dy))) return
    const by = { x: dx / camera.zoom, y: dy / camera.zoom }
    const others = cells.filter((one) => one !== own)
    const pushed = pushedAside(shifted(own.outline, by.x, by.y), others, CELLS_APART, was.aside ?? NOWHERE)
    hand = { ...was, aside: { ...pushed, [was.key]: by } }
  }
  function setSpaceDown({ key, aside }: Carry) {
    if (aside) {
      for (const [one, by] of Object.entries(aside)) shiftSpace(one, by)
      partSpaces(key, true)
    } else if (key === spaceKey) close()
    else void workspace.showSpace(key).then(close)
  }
  function keyed(event: KeyboardEvent) {
    if (overlays.depth > layers) return
    const undo = shortcuts.pressed('edit.undo', event)
    if (undo || shortcuts.pressed('edit.redo', event) || shortcuts.pressed('edit.redo.alt', event)) {
      event.preventDefault()
      void (undo ? workspace.undoFileAction() : workspace.redoFileAction())
      return
    }
    const way = wayOf(event.key)
    if (!way || chorded(event)) return
    const from = windows.findIndex((one) => one.tab.id === at)
    const boxes = windows.map((one) => one.slot)
    const next = windows[walk(boxes, Math.max(from, 0), way)]
    if (!next) return
    event.preventDefault()
    at = next.tab.id
    look(showing(camera, next.slot, screenRoom))
    holdKeys()
  }
  function wheeled(event: WheelEvent) {
    event.preventDefault()
    look(camera)
    const from = zoomer.goal()
    const { zoom, ease } = aimed(from, event)
    if (out) zoomer.toward(pointOf(event), zoom / from, ease)
  }
  const offstage = retried(() => import('./Offstage.svelte'))
</script>

<svelte:window
  bind:innerWidth={width}
  bind:innerHeight={height}
  onfocusin={keptFromBehind}
  onfocusout={() => setTimeout(keysLost, 0)}
  onkeydown={(event: KeyboardEvent) => {
    if (shown && out && event.target === document.body) keyed(event)
  }}
/>

{#if shown}
  <div class="under" aria-hidden="true" bind:this={under}>
    <div
      class="world"
      style:transform="translate({camera.x}px, {camera.y}px) scale({camera.zoom})"
      style:--overview-line={1 / restZoom}
      style:--overview-names={Math.min(unzoom, NAMES_MOST)}
      style:--overview-space-names={Math.min(unzoom, SPACE_NAMES_MOST)}
    >
      {#if cellsShown.length}
        <div class="bubbles" style:opacity={bubblesSeen ? 1 : 0} style:--scope-ms="{stillness() ? 0 : SCOPE_MS}ms">
          <Cells bind:this={bubbles} cells={cellsShown} pushed={pushedNow} holding={held !== null} inside={insideOf} />
        </div>
      {/if}
      <svg class="seams" width="1" height="1">
        {#each seams as seam (seam.id)}
          <path d={seamPath(seam)} />
        {/each}
      </svg>
      {#each windows.slice(0, extras) as { slot, tab } (tab.id)}
        <span
          class="caption"
          style:translate="{slot.x}px {slot.y + slot.h + 8}px"
          style:width="calc({slot.w}px / var(--overview-names))"
          use:part={[tab.id, 'caption']}
        >
          <TabMark {tab} /><span class="caption-name">{tab.shown}</span>
        </span>
      {/each}
    </div>
  </div>

  <div
    class="canvas"
    bind:this={canvasNode}
    role="dialog"
    aria-modal="true"
    aria-label="Tabs"
    tabindex="-1"
    use:trap
    onwheel={wheeled}
    onkeydown={keyed}
    onpointerdown={grounded}
    onpointermove={moved}
    onpointerup={letGo}
    onpointercancel={letGo}
    onselectstart={(event) => event.preventDefault()}
    ondragstart={(event) => event.preventDefault()}
  >
    <div class="floor" class:is-over={over !== null} style:top="{barBottom}px" aria-hidden="true"></div>

    <div class="top" style:--overview-top="{barBottom > 0 ? barBottom : ROW}px" bind:this={top}>
      {#if workspace.shownSpaces.length > 1}
        <button class="orden-chip scope" type="button" aria-pressed={all} onclick={() => void showAll(!all)}
          >{all ? 'Only this space' : 'All spaces'}</button
        >
      {/if}
      <button class="orden-button is-quiet tidy" type="button" onclick={tidy}>Tidy up</button>
    </div>

    <p class="blank" bind:this={blank} hidden={windows.length > 0 || cellsShown.length > 1 || (all && !sets)}>
      {all ? 'No tabs open' : 'No tabs in this space'}
    </p>

    {#each windows as { slot, tab }, index (tab.id)}
      {@const face = faceOf(slot, tab)}
      {@const live = movesAsWindow(tab.id)}
      {@const rider = tab.id in asWindows}
      {@const copy = copies[tab.id]}
      <button
        class="window"
        class:is-at={at === tab.id}
        class:unsaved={isDraft(tab.note)}
        style:width="{slot.w}px"
        style:height="{slot.h}px"
        aria-label={tab.shown}
        aria-current={tab.id === workspace.activeTabId ? 'page' : undefined}
        class:is-front={tab.id === workspace.activeTabId}
        class:is-held={heldIds.has(tab.id)}
        class:is-chosen={chosen.includes(tab.id)}
        aria-pressed={chosen.length ? chosen.includes(tab.id) : undefined}
        onfocus={() => (at = tab.id)}
        onclick={(event) => clicked(event, tab)}
        onpointerdown={(event) => pressed(event, tab.id)}
        use:part={[tab.id, 'window']}
      >
        <span class="face-box" style:scale={slot.w / face.w} use:part={[tab.id, 'face']}>
          {#if (!live || readsUp(tab)) && (index < extras || index < faced)}
            <WindowFace
              {tab}
              face={faces.of(tab.id)}
              width={face.w}
              height={face.h}
              flying={phase !== 'still'}
              {live}
            />
          {/if}
        </span>
        <span class="chip" class:is-copy={copy && !rider} aria-hidden="true" use:part={[tab.id, 'chip']}>
          {#if copy && !rider}
            <span class="chip-copy" use:holding={copy}></span>
          {:else}
            <span class="chip-inner"><TabMark {tab} /><span class="chip-name">{tab.shown}</span></span>
          {/if}
        </span>
        <span class="ring" style:--overview-line={1 / restZoom} aria-hidden="true" use:part={[tab.id, 'ring']}></span>
      </button>
      {#if index < extras}
        <button
          class="closer"
          class:is-front={tab.id === workspace.activeTabId}
          class:is-held={heldIds.has(tab.id)}
          type="button"
          tabindex="-1"
          title="Close"
          aria-label="Close"
          onpointerdown={(event) => event.stopPropagation()}
          onclick={() => void workspace.closeAsking(tab.id)}
          use:part={[tab.id, 'closer']}
        >
          <Cross />
        </button>
      {/if}
      {#if copy && rider}
        <span
          class="rider"
          class:is-front={tab.id === workspace.activeTabId}
          aria-hidden="true"
          use:holding={copy}
          use:part={[tab.id, 'rider']}
        ></span>
      {/if}
    {/each}
  </div>
  {#if out && phase === 'still'}
    {#await quietly(offstage()) then Offstage}
      <Offstage.default
        tabs={windows.flatMap(({ tab }) => (tab.id in asWindows ? [] : [tab]))}
        width={stageSize.w}
        height={stageSize.h}
      />
    {/await}
  {/if}
{/if}

<style>
  @property --overview-bar {
    syntax: '<number>';
    inherits: false;
    initial-value: 0;
  }
  :global(
    html[data-overview]
      :is(header[data-chrome='top'] :is(button, [role='button']), [data-side-toggle]):not(
        [data-overview-keeps],
        [data-overview-keeps] *,
        [data-box] *
      )
  ) {
    opacity: calc(1 - var(--overview-open, 1));
    pointer-events: none;
  }
  .canvas,
  .under {
    --overview-cell-name: calc(var(--text-base) * 1.6);
  }
  .canvas {
    width: 0;
    height: 0;
    outline: none;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .floor {
    position: fixed;
    inset: 0;
    z-index: var(--z-raised);
  }
  .floor.is-over {
    cursor: pointer;
  }
  .top {
    position: fixed;
    z-index: var(--z-bar);
    top: calc(var(--overview-top, 0px) / 2);
    left: 50%;
    display: flex;
    gap: var(--space-2);
    align-items: center;
    translate: -50% calc(-50% - 8px);
    opacity: 0;
  }
  .tidy {
    white-space: nowrap;
  }
  .blank {
    position: fixed;
    z-index: var(--z-popover);
    top: 50%;
    left: 50%;
    margin: 0;
    translate: -50% -50%;
    color: var(--muted);
    font-size: var(--overview-cell-name);
    opacity: 0;
    pointer-events: none;
  }
  .under {
    position: fixed;
    inset: 0;
    z-index: var(--z-raised);
    overflow: hidden;
    opacity: 0;
    pointer-events: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .world,
  .seams,
  .bubbles,
  .face-box,
  .chip,
  .caption {
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: 0 0;
  }
  .world {
    width: 0;
    height: 0;
  }
  .seams {
    overflow: visible;
  }
  .bubbles {
    transition: opacity var(--scope-ms) var(--ease-in-out);
  }
  .seams path {
    fill: none;
    stroke: color-mix(in srgb, var(--accent) 55%, var(--muted));
    stroke-width: calc(2.5px * var(--overview-line, 1));
    stroke-linecap: round;
  }
  .window,
  .rider,
  .closer {
    position: fixed;
    top: 0;
    left: 0;
    transform-origin: 0 0;
  }
  .window {
    padding: 0;
    border: 0;
    color: var(--text);
    font: inherit;
    text-align: start;
    overflow: hidden;
    background: none;
    box-shadow: 0 24px 64px -12px rgb(0 0 0 / 0.26);
    cursor: pointer;
    outline: none;
    touch-action: none;
    pointer-events: auto;
  }
  :global(html[data-overview] header[data-chrome='top']) {
    z-index: var(--z-bar);
  }
  .window,
  .closer,
  .rider {
    z-index: var(--z-popover);
  }
  .window.is-front,
  .closer.is-front,
  .rider.is-front {
    z-index: var(--z-float);
  }
  .window.is-held,
  .closer.is-held {
    z-index: calc(var(--z-bar) - 1);
  }
  .window.is-held {
    box-shadow:
      var(--shadow-lg),
      0 32px 80px -16px rgb(0 0 0 / 0.35);
    cursor: grabbing;
  }
  .chip-copy {
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
  }
  .chip {
    display: flex;
    align-items: center;
    background: var(--tab-active, var(--surface));
    pointer-events: none;
  }
  .chip.is-copy {
    background: none;
  }
  .chip-inner {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    padding: 0 var(--space-3);
    color: var(--text);
    white-space: nowrap;
  }
  .chip-name,
  .caption-name {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ring {
    --ring: 1.5px;
    position: absolute;
    inset: 0;
    opacity: var(--overview-open, 1);
    border-style: solid;
    border-color: color-mix(in srgb, var(--line) 80%, transparent);
    border-width: calc(var(--ring) * var(--overview-line, 1) * var(--flight-y, 1))
      calc(var(--ring) * var(--overview-line, 1) * var(--flight-x, 1));
    border-radius: inherit;
    pointer-events: none;
  }
  .window.unsaved .ring {
    --ring: 2px;
    border-style: dashed;
    border-color: color-mix(in srgb, var(--muted) 75%, transparent);
  }
  .window:hover .ring {
    border-color: var(--line-strong);
  }
  .window.is-chosen .ring {
    --ring: 3px;
    border-style: solid;
    border-color: var(--accent);
  }
  .window.is-at:focus-visible .ring {
    --ring: 2.5px;
    border-style: solid;
    border-color: var(--accent);
  }
  .rider {
    opacity: 0;
    pointer-events: none;
  }
  .closer {
    --closer-size: 22px;
    display: flex;
    align-items: center;
    justify-content: center;
    width: var(--closer-size);
    height: var(--closer-size);
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 50%;
    color: var(--danger);
    background: var(--surface-2);
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.22);
    transform: scale(1) translate(-50%, -50%);
    opacity: 0;
    pointer-events: none;
    transition:
      opacity var(--dur-fast) var(--ease-out),
      background var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out),
      transform var(--dur-fast) var(--ease-out);
  }
  .closer :global(.orden-cross) {
    width: 12px;
    height: 12px;
    stroke-width: 2.25;
  }
  .window:hover + .closer,
  .closer:hover,
  .closer:focus-visible {
    opacity: var(--near, 0);
    pointer-events: auto;
  }
  @media (hover: hover) {
    .closer {
      pointer-events: auto;
    }
    .window:has(+ .closer:hover) .ring {
      border-color: var(--line-strong);
    }
  }
  .closer.is-away {
    pointer-events: none;
  }
  .closer.is-held {
    visibility: hidden;
  }
  .closer:hover,
  .closer:focus-visible {
    color: color-mix(in srgb, var(--danger) 86%, var(--text-strong));
    background: linear-gradient(var(--surface-hover), var(--surface-hover)), var(--surface-2);
    transform: scale(1.18) translate(-50%, -50%);
  }
  .closer:active {
    background: linear-gradient(var(--surface-press), var(--surface-press)), var(--surface-2);
    transform: scale(0.94) translate(-50%, -50%);
  }
  .caption {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    color: var(--text);
    font-size: var(--text-base);
    white-space: nowrap;
    opacity: 0;
    scale: var(--overview-names);
  }
</style>
