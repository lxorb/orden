<script lang="ts">
  import { tick as laidOut, untrack } from 'svelte'
  import { chorded, HOLD_TO_LIFT, layer, overlays, Cross, retried, quietly } from '../../ui-kit/src/api'
  import { resting as sprung, land, spring, step } from '../../springs/src/api'
  import { fade, keep, LAYER, stillness, storedText } from '../../platform/src/api'
  import { Motion } from '../../camera/src/api'
  import { trap } from '../../ui-controls/src/api'
  import { paletteWords, tabOverview, workspace } from '../../workspace/src/api'
  import { mayCarry, movingOf, moveToSpace, spacesFor } from '../../workspace/src/late'
  import { spoken, TabMark } from '../../marks/src/api'
  import { webPages } from '@orden/contracts'
  import { isDraft, type Tab } from '../../documents/src/api'
  import { canWriteAt } from '../../sharing/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { type Frame, paneInUse, panesIn } from '../../panes/src/api'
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
  import { drawn, FINEST_SHARE, Flight, type Laid, paneDrawn, type Pose } from './flight'
  import { groundUnder, parted, readsBefore, settled, stripPlace } from './free'
  import { forgetLater, holdLater, later, laterFirst, letLaterGo } from './later'
  import {
    around,
    type Box,
    captioned,
    type Ground,
    groundsOf,
    groundsShown,
    lay,
    most,
    NAMES_MOST,
    pageFor,
    paneSizes,
    type Point,
    type Size,
    type Slot,
    WIDEST,
    windowOf,
  } from './layout'
  import { marked, shownBox, tabsInStrips } from './mirror'
  import { boundsOf, boxOutline, holds, middleOf, moved as shifted, type Outline } from './outline'
  import { inRows, meets, packed, pushedAside } from './pack'
  import { places, showsAllAtFirst } from './places.svelte'
  import { walk, wayOf } from './walk'
  import { atOnce, costOf, readBy, readsUp } from './warm'
  import WindowFace from './WindowFace.svelte'

  let phase = $state<'gone' | 'waiting' | 'flying' | 'still'>('gone')
  const shown = $derived(phase !== 'gone')
  const out = $derived(tabOverview.open)
  let width = $state(window.innerWidth)
  let height = $state(window.innerHeight)
  const margin = $derived(Math.min(56, width / 20))
  const ROW = 60
  let barBottom = $state(0)
  const barOf = () =>
    Math.max(0, document.querySelector('header[data-chrome="top"]')?.getBoundingClientRect().bottom ?? 0)
  let panes = $state.raw<Record<string, Size>>({})
  interface AsWindow extends Laid {
    node: HTMLElement
  }
  let asWindows = $state.raw<Readonly<Record<string, AsWindow>>>({})
  let strip = $state.raw<ReturnType<typeof tabsInStrips>>(new Map())
  const screenRoom = $derived.by((): Box => {
    const y = (barBottom > 0 ? barBottom : ROW) + margin / 2
    return { x: margin, y, w: Math.max(width - 2 * margin, 200), h: Math.max(height - y - margin, 160) }
  })
  const roomAt = ({ x, y }: Point): Box => ({ x, y, w: screenRoom.w, h: page.h })
  const ORIGIN = { x: 0, y: 0 }
  const spaceKey = $derived(workspace.activeSpaceId ?? 'global')
  const placeOf = (key: string): Box => roomAt(places.at(key) ?? places.at(spaceKey) ?? ORIGIN)

  let camera = $state.raw<Camera>({ x: 0, y: 0, zoom: 1 })
  const NOBODY: readonly string[] = []
  let trip = $state.raw<{ goal: Camera; leaving: readonly string[] } | null>(null)
  const leaving = $derived(trip?.leaving ?? NOBODY)
  let readZoom = $state(1)
  let restZoom = $state(1)
  let unmoved = false
  const motion = new Motion<Point>({
    camera: () => ({ x: camera.x, y: camera.y, scale: camera.zoom }),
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
    lookingAt(
      around(cells.map(({ outline }) => boundsOf(outline))) ?? placeOf(spaceKey),
      screenRoom,
      smallest,
      slotOf.get(workspace.activeTabId ?? ''),
    )
  function lookAtAll() {
    trip = null
    camera = wholeOf(cells)
    readZoom = restZoom = camera.zoom
  }
  function flyTo(goal: Camera, leaving = NOBODY) {
    if (!out) return
    motion.stop()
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

  const SPACE_NAMES_MOST = 2
  const NAME_SIZE = 1.6
  const NAME_ROOM = 72
  const NAME_OVER = 12
  const CELLS_APART = 4
  function standIn(place: Box): Box {
    const w = (place.w * WIDEST) / 2
    const { h } = windowOf({ w, h: (w * place.h) / Math.max(place.w, 1) }, w)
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
  function filled(inside: readonly Slot[], place: Box): Box[] {
    if (!inside.length) return [standIn(place)]
    const grounds = groundsShown(inside)
    return grounds.length ? grounds : inside.map(captioned)
  }
  const outlineFor = (key: string, inside: readonly Slot[], place: Box): Outline =>
    outlineOf(filled(inside, place), NAME_ROOM, nameWide(key))

  const ALL = 'orden:overview-spaces'
  let all = $state(showsAllAtFirst(storedText(ALL)))
  let bubblesSeen = $state(untrack(() => all))
  const SCOPE_MS = 420
  const frameOf = (key: string): Frame | null => workspace.sets.deskOf(key)?.frame ?? null
  const shownKeys = $derived.by(() => {
    const others = workspace.activeSpaceId ? workspace.shownSpaces.map((one) => one.id) : []
    const drawn = others.filter(
      (key) => key !== spaceKey && (all || leaving.includes(key)) && workspace.sets.deskOf(key),
    )
    return [spaceKey, ...drawn]
  })
  const frames = $derived(
    shownKeys.flatMap((key) => {
      const frame = frameOf(key)
      return frame ? [{ key, frame }] : []
    }),
  )
  const spaces = $derived(
    new Map(frames.flatMap(({ key, frame }) => panesIn(frame).map((pane) => [pane.id, key] as const))),
  )
  const spaceOf = (paneId: string) => spaces.get(paneId)
  const lyingIn = (key: string, windows: readonly Slot[]) => windows.filter((one) => spaceOf(one.paneId) === key)
  const byId = $derived(new Map(workspace.tabs.map((tab) => [tab.id, tab])))
  const onStrip = (id: string) => !byId.get(id)?.essential
  const laidSizes = $derived(
    new Map(frames.flatMap(({ frame }) => [...paneSizes(frame, { w: width, h: Math.max(1, height - barBottom) })])),
  )
  const seen = (box: Size | null | undefined): box is Size => !!box && box.w > 0 && box.h > 0
  function sizeOf(paneId: string): Size | null {
    const pane = paneOf(paneId)
    return pane && windowOf(pane, width)
  }
  function paneOf(paneId: string): Size | null {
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
  const page = $derived(
    pageFor(
      frames.map((one) => one.frame),
      screenRoom,
      laying,
    ),
  )
  const scale = $derived(page.scale)
  const SMALLEST_SEEN = 96
  const tidied = $derived.by(() => {
    const room = roomAt(ORIGIN)
    return new Map(frames.map(({ key, frame }) => [key, outlineFor(key, lay(frame, room, laying, scale), room)]))
  })
  const smallest = $derived(
    Math.min(
      SMALLEST_SEEN / Math.max(page.window, 1),
      screenRoom.w / most([...tidied.values()].map((one) => boundsOf(one).w)),
    ),
  )
  const grids = $derived(
    frames.map(({ key, frame }) => ({ key, frame, slots: lay(frame, placeOf(key), laying, scale) })),
  )
  const resting = $derived.by(() => {
    const put = places.windows
    const lying = grids.flatMap((one) =>
      one.slots.map((slot) => ({ ...slot, x: put[slot.id]?.x ?? slot.x, y: put[slot.id]?.y ?? slot.y })),
    )
    return parted(settled(lying, new Set(Object.keys(put))), spaceOf)
  })

  interface Finger extends Point {
    pointer: number
    since: number
  }
  interface Press extends Finger {
    kind: 'press'
    id: string
  }
  interface Drag {
    kind: 'drag'
    pointer: number
    id: string
    grip: Point
    at: Point
    group: readonly (Size & { id: string; dx: number; dy: number })[]
    ids: ReadonlySet<string>
    left: readonly Slot[]
    from: string
    goes: readonly string[]
    turns: boolean
    pane: string | null
    landing: string | null
  }
  interface Carry extends Finger {
    kind: 'space'
    key: string
    aside: Readonly<Record<string, Point>> | null
  }
  interface Floor {
    kind: 'floor'
    fingers: readonly Finger[]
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
  const standing = $derived([...resting.filter((slot) => !heldIds.has(slot.id)), ...(held?.left ?? [])])
  const cells = $derived(
    grids.map(({ key }) => {
      const own = lyingIn(key, standing)
      const box = around(own.map(captioned)) ?? standIn(placeOf(key))
      return { key, box, outline: outlineFor(key, own, placeOf(key)) }
    }),
  )
  function handedOver({ ids, pane, left }: Drag): Slot[] {
    const over = resting.map((slot) => (pane && ids.has(slot.id) ? { ...slot, paneId: pane } : slot))
    return [...over, ...left.filter((one) => over.every(({ paneId }) => paneId !== one.paneId))]
  }
  const slots = $derived.by((): Slot[] =>
    (held ? parted(handedOver(held), spaceOf, heldBoxes) : resting).map((slot) => {
      const by = aside[spaceOf(slot.paneId) ?? '']
      return by ? { ...slot, x: slot.x + by.x, y: slot.y + by.y } : slot
    }),
  )
  const slotOf = $derived(new Map(slots.map((slot) => [slot.id, slot])))
  const taking = $derived(new Set(slots.filter((slot) => heldIds.has(slot.id)).map((slot) => slot.paneId)))
  const grounds = $derived(
    shownKeys
      .filter((key) => !leaving.includes(key))
      .flatMap((key) => {
        const tint = workspace.tintFor(key)
        return groundsShown(lyingIn(key, slots)).map((one) => ({ ...one, tint, takes: taking.has(one.id) }))
      }),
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

  function placeNew(keys: readonly string[]) {
    const fresh = keys.flatMap((key) => {
      const outline = places.at(key) ? null : tidied.get(key)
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
        const outline = tidied.get(key)
        return outline ? [{ key, ...boundsOf(outline) }] : []
      })
    const spots = inRows(boxes, CELLS_APART, screenRoom, smallest)
    return Object.fromEntries(
      boxes.map(({ key, x, y }, i) => [key, roomAt({ x: (spots[i]?.x ?? 0) - x, y: (spots[i]?.y ?? 0) - y })]),
    )
  }
  function arrange(keys: readonly string[]) {
    if (!places.byHand) return places.tidy(sortedPlaces(keys))
    placeNew(keys)
    partSpaces(spaceKey)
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
    const own = lyingIn(key, resting)
    places.keepWindows(
      Object.fromEntries(own.map((one) => [one.id, { ...one, x: one.x + x, y: one.y + y }])),
      workspace.tabs,
    )
    const place = places.at(key)
    if (place) places.moved({ [key]: { ...place, x: place.x + x, y: place.y + y } })
  }

  function faceOf(slot: Slot, tab: Tab): Size {
    const by = readBy(slot.w, readZoom)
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
  function holding(node: HTMLElement, copy: HTMLElement) {
    node.replaceChildren(copy)
    return { update: (next: HTMLElement) => node.replaceChildren(next) }
  }
  function insideOf(key: string): Box[] {
    const own = lyingIn(key, slots).map((slot) => {
      const card = cards.get(slot.id)
      return card?.arrived ? { ...slot, ...card.flight?.pose } : slot
    })
    const { x, y } = aside[key] ?? ORIGIN
    const place = placeOf(key)
    return filled(own, { ...place, x: place.x + x, y: place.y + y })
  }
  const belowHead = ({ box, head }: Laid) => new DOMRect(box.x, box.y + head, box.width, box.height - head)
  const onCanvas = ({ x, y, width: w, height: h }: DOMRect, tab: number): Pose => ({
    ...boxToCanvas(camera, { x, y, w, h }),
    tab,
    alpha: 1,
  })
  const lying = ({ x, y, w, h }: Box, alpha = 1): Pose => ({ x, y, w, h, tab: 0, alpha })
  function lifted({ x, y, w, h }: Slot): Pose {
    const less = 0.9
    return { x: x + (w * (1 - less)) / 2, y: y + (h * (1 - less)) / 2, w: w * less, h: h * less, tab: 0, alpha: 0 }
  }
  function homeOf(tab: Tab, slot: Slot): Pick<Card, 'home' | 'rider'> {
    const chip = strip.get(tab.id)?.box
    const one = asWindows[tab.id]
    if (!one) return { home: chip ? onCanvas(chip, 1) : lifted(slot), rider: null }
    const box = belowHead(one)
    return {
      home: onCanvas(box, 0),
      rider: chip ? { dx: chip.x - box.x, dy: chip.y - box.y, width: box.width } : null,
    }
  }

  let at = $state<string | null>(null)
  const LONGEST_FRAME = 1 / 30
  const STANDS = 100
  let standsBy = 0
  let frameAsked = 0
  let last = 0
  const opening = spring(0, FINEST_SHARE)
  let bubbles = $state<{ wake: () => void }>()
  let trays: { node: HTMLElement; flight: Flight }[] = []
  function layTray(node: HTMLElement, { pose }: Flight) {
    node.style.translate = `${pose.x}px ${pose.y}px`
    node.style.width = `${pose.w}px`
    node.style.height = `${pose.h}px`
  }
  function tray(node: HTMLElement, ground: Ground) {
    const flight = new Flight(lying(ground))
    trays.push({ node, flight })
    layTray(node, flight)
    return {
      update: (next: Ground) => flight.aim(lying(next), camera.zoom),
      destroy: () => (trays = trays.filter((one) => one.node !== node)),
    }
  }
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
    for (const { node, flight } of trays) {
      if (still || hand.kind === 'space') flight.land()
      if (!flight.step(seconds)) moving = true
      layTray(node, flight)
    }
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
    if (!out) gone()
  }
  function begin() {
    webPages().clearWay()
    letLaterGo()
    phase = 'flying'
    document.documentElement.dataset.overview = 'slide'
    dimmed = [
      ...document.querySelectorAll<HTMLElement>(
        "header[data-chrome='top'] :is(button, [role='button']), [data-side-toggle], [data-pane]:has(> .card > .here)",
      ),
    ]
    slides = [...document.querySelectorAll<HTMLElement>("[data-chrome='start'], [data-chrome='end']")]
  }
  let canvasNode = $state<HTMLElement>()
  let top = $state<HTMLElement>()
  let under = $state<HTMLElement>()
  let blank = $state<HTMLElement>()
  let dimmed: HTMLElement[] = []
  let slides: HTMLElement[] = []
  function dress(at: number | null) {
    const open = at === null ? null : Math.round(at / FINEST_SHARE) * FINEST_SHARE
    const value = open === null ? null : String(open)
    for (const one of dimmed) one.style.setProperty('--overview-open', value)
    for (const one of slides) {
      const way = one.dataset.chrome === 'end' ? 100 : -100
      one.style.setProperty('translate', open === null ? null : `${way * open}% 0`)
    }
    if (open === null || value === null) return
    if (under) under.style.opacity = value
    if (blank) blank.style.opacity = value
    if (!top) return
    top.style.opacity = value
    top.style.translate = `-50% calc(-50% + ${(1 - open) * -8}px)`
  }
  const offBy = (a: Box, b: Box) =>
    Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.w - b.w) + Math.abs(a.h - b.h)
  function awayFromStrip() {
    const ids = [...cards.keys()]
    if (ids.join(' ') !== tabOverview.out.join(' ')) tabOverview.out = ids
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
    const drawnYet = phase === 'waiting' ? 0 : 1
    Object.assign(frame.style, styles.window, { opacity: String(Number(styles.window.opacity) * drawnYet) })
    Object.assign(face.style, styles.face)
    Object.assign(chip.style, styles.chip)
    const tab = byId.get(id)
    const lift = opening.at
    if (tab && id in asWindows && readsUp(tab)) face.style.opacity = String(Number(styles.face.opacity) * lift)
    frame.style.boxShadow = heldIds.has(id) ? '' : `0 ${24 * lift}px ${64 * lift}px ${-12 * lift}px rgb(0 0 0 / 0.26)`
    ring.style.setProperty('--overview-open', String(lift))
    ring.style.setProperty('--flight-x', String(slot.w / Math.max(pose.w, 1)))
    ring.style.setProperty('--flight-y', String(slot.h / Math.max(pose.h, 1)))
    paintRider(card, pose, slot, drawnYet)
    const near = Math.max(0, 1 - offBy(pose, slot) / CAPTION_NEAR) * Math.max(0, 1 - pose.tab * 3) * pose.alpha
    const cut = heldIds.has(id) ? 0 : Math.max(0, barBottom - (camera.y + pose.y * camera.zoom)) * near
    frame.style.clipPath = cut > 0 ? `inset(${(cut * slot.h) / Math.max(pose.h * camera.zoom, 1)}px -100px -100px)` : ''
    if (phase !== 'waiting') movePane(id, pose, cut)
    if (caption) caption.style.opacity = String(near)
    if (!closer) return
    const cornerY = camera.y + slot.y * camera.zoom
    closer.style.setProperty('--near', String(near))
    closer.style.translate = `${camera.x + (slot.x + slot.w) * camera.zoom}px ${cornerY}px`
    closer.style.visibility = cornerY < barBottom ? 'hidden' : ''
    closer.style.pointerEvents = near < CLOSER_NEAR ? 'none' : ''
  }
  function paintRider({ nodes, rider, home }: Card, pose: Pose, slot: Slot, drawnYet: number) {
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
    node.style.opacity = String(Math.min(1, Math.max(0, 1 - down / 0.6)) * pose.alpha * drawnYet)
  }
  function stackOf(id: string): string {
    if (heldIds.has(id)) return 'calc(var(--z-bar) - 1)'
    return id === workspace.activeTabId ? 'var(--z-float)' : 'var(--z-popover)'
  }
  function movePane(id: string, pose: Pose, cut: number) {
    const one = asWindows[id]
    if (!one) return
    Object.assign(one.node.style, paneDrawn(pose, camera, one, corner, opening.at, cut), {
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
  const frontsNow = () => workspace.panes.all.map((one) => `${one.id} ${one.activeTabId}`).join()
  let fronts = ''
  function measurePanes() {
    for (const { node } of Object.values(asWindows)) putBack(node)
    asWindows = Object.fromEntries(
      workspace.panes.all.flatMap(({ id, activeTabId }) => {
        const one = activeTabId && byId.has(activeTabId) ? framed(id) : null
        return one && activeTabId ? [[activeTabId, one] as const] : []
      }),
    )
    fronts = frontsNow()
  }
  function aim(windows: readonly { slot: Slot; tab: Tab }[], open: boolean) {
    const measured = !open || fronts !== frontsNow()
    if (measured) measurePanes()
    if (!open || windows.some(({ tab }) => !strip.has(tab.id))) strip = tabsInStrips(workspace.tabs)
    for (const { slot, tab } of windows) {
      const card = cards.get(tab.id)
      if (!card) continue
      if (!open || !card.flight) Object.assign(card, homeOf(tab, slot))
      if (!card.flight) {
        card.flight = new Flight(card.home ?? lying(slot))
        paint(tab.id)
      }
      if (heldIds.has(tab.id)) continue
      const key = spaceOf(slot.paneId) ?? ''
      const to = open ? lying(slot, leaving.includes(key) ? 0 : 1) : card.home
      if (to) card.flight.aim(to, camera.zoom)
      if (open && aside[key]) card.flight.land()
    }
    if (measured) Object.keys(asWindows).forEach(paint)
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
  function framed(pane: string): AsWindow | null {
    const node = marked('pane', pane)
    const box = node?.getBoundingClientRect()
    if (!node || !box || box.width <= 0 || box.height <= 0) return null
    const style = getComputedStyle(node)
    const of = (one: string) => parseFloat(one) || 0
    return {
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
    if (stillness()) webPages().clearWay()
    standsBy = stands ? performance.now() + STANDS : 0
    void stands?.finally(() => (standsBy = 0))
    corner = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--card-radius')) || 0
    barBottom = barOf()
    nameFont = fontOfNames()
    strip = tabsInStrips(workspace.tabs)
    measurePanes()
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
    for (const [id, one] of Object.entries(asWindows)) {
      const tab = byId.get(id)
      if (tab) later(() => faces.take(tab.paneId, tab, belowHead(one)))
    }
    faced = atOnce(
      windows.map(({ tab }) => {
        const face = faces.of(tab.id)
        return tab.id in asWindows && !readsUp(tab) ? 0 : costOf(tab, face ? faceSize(face) : 0)
      }),
    )
    at = workspace.activeTabId
    phase = 'waiting'
  }
  function leave() {
    if (phase === 'still') phase = 'flying'
    motion.stop()
    trip = null
    hand = FREE
    chosen = []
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
    strip = new Map()
    tabOverview.out = []
    delete document.documentElement.dataset.overview
    void webPages().letGo()
    dress(null)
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
    const shut = layer('asks', true, close)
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

  function open(tab: Tab) {
    workspace.activate(tab.id)
    close()
  }
  function clicked(event: MouseEvent, tab: Tab) {
    if (hand.kind === 'free' && hand.dropped) hand = FREE
    else if (!event.ctrlKey && !event.metaKey) open(tab)
    else chosen = chosen.includes(tab.id) ? chosen.filter((one) => one !== tab.id) : [...chosen, tab.id]
  }
  const pointOf = (event: MouseEvent): Point => ({ x: event.clientX, y: event.clientY })
  function mayTake(pointer: number): boolean {
    if (hand.kind === 'floor') return hand.fingers.every((one) => one.pointer === pointer)
    return hand.kind === 'free' || hand.kind === 'press' || hand.pointer === pointer
  }
  function touched(event: PointerEvent, node: Element, alone: (finger: Finger) => Press | Carry | Floor) {
    const finger = { pointer: event.pointerId, since: event.timeStamp, ...pointOf(event) }
    const others = event.isPrimary ? [] : fingersOf(hand)
    if (!others.length && !mayTake(event.pointerId)) return
    node.setPointerCapture(event.pointerId)
    hand = others.length ? { kind: 'floor', fingers: [...others, finger], moving: true } : alone(finger)
  }
  function fingersOf(one: typeof hand): readonly Finger[] {
    if (one.kind === 'floor') return one.fingers
    return one.kind === 'press' || (one.kind === 'space' && !one.aside) ? [one] : []
  }
  const scrolls = (event: PointerEvent, { x, y, since }: Finger) =>
    event.pointerType === 'touch' &&
    event.timeStamp - since < HOLD_TO_LIFT &&
    isDrag(event.clientX - x, event.clientY - y)
  function pressed(event: PointerEvent, id: string) {
    if (event.button !== 0 || !out) return
    touched(event, event.currentTarget as HTMLElement, (finger) => ({ kind: 'press', id, ...finger }))
    event.stopPropagation()
  }
  function grounded(event: PointerEvent) {
    if (!(event.target instanceof Element) || !event.target.closest('.floor')) return
    const key = out && event.button === 0 ? bubbleAt(event) : null
    look(camera)
    touched(event, event.target, (finger) =>
      key ? { kind: 'space', key, aside: null, ...finger } : { kind: 'floor', fingers: [finger], moving: false },
    )
  }
  function moved(event: PointerEvent) {
    const [finger] = fingersOf(hand)
    if (hand.kind === 'free') over = bubbleAt(event)
    else if (hand.kind === 'floor') pan(event, hand)
    else if (hand.pointer !== event.pointerId) return
    else if (finger && scrolls(event, finger)) pan(event, { kind: 'floor', fingers: [finger], moving: true })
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
      const ended = was.moving && event.target instanceof Element && event.target.closest('.window') ? DROPPED : FREE
      hand = fingers.length ? { ...was, fingers } : ended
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
    const now = { ...was, ...pointOf(event) }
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
    const from = spaceOf(own.paneId) ?? spaceKey
    const moves = tabs.length > 0 && lying.every((one) => spaceOf(one.paneId) === from && onStrip(one.id))
    const goes = moves
      ? spacesFor(
          tabs.map((tab) => ({ ...movingOf(tab), at: workspace.spaceOfTab(tab) })),
          workspace,
          canWriteAt,
          mayCarry,
        ).map((one) => one.id)
      : []
    const others = resting.filter((one) => !ids.includes(one.id))
    const left = lying
      .filter((one) => others.every(({ paneId }) => paneId !== one.paneId))
      .map((one) => ({ ...one, id: `${one.id} left` }))
    const turns = moves && from === spaceKey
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
      left,
      from,
      goes,
      turns,
      pane: turns ? own.paneId : null,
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
    const landing = cell === from ? null : cell
    const { w, h } = was.group[0] ?? { w: 0, h: 0 }
    const near = groundUnder(groundsOf(lyingIn(cell, standing)), { ...at, w, h }, was.pane)
    const desk = landing === null ? null : workspace.sets.deskOf(landing)
    const pane = near ?? (desk ? paneInUse(desk.frame, desk.focusedId).id : null)
    hand = { ...was, at, landing, pane: landing || was.turns ? pane : null }
    for (const [id, box] of heldBoxes) {
      cards.get(id)?.flight?.hold(box)
      paint(id)
    }
    run()
  }
  function setDown({ id, ids, from, landing, pane }: Drag, lying: readonly Slot[]) {
    const stay = landing ? lying.filter((one) => !ids.has(one.id)) : lying
    places.keepWindows(Object.fromEntries(stay.map((one) => [one.id, one])), workspace.tabs)
    if (landing) return void carry([...ids], landing, pane ?? undefined)
    const own = lyingIn(spaceKey, lying).filter((one) => onStrip(one.id))
    const group = own.filter((one) => ids.has(one.id)).sort(readsBefore)
    const box = group.find((one) => one.id === id)
    if (box && group.length === ids.size) {
      const strip = own.filter((one) => one.paneId === box.paneId && !ids.has(one.id)).sort(readsBefore)
      const before = strip.find((one) => readsBefore(box, one) < 0)?.id ?? null
      for (const one of group) drop(one.id, box.paneId, before)
    }
    partSpaces(from)
  }
  async function carry(ids: readonly string[], into: string, pane?: string) {
    const went = await moveToSpace(ids, into, pane)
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
    else {
      void workspace.showSpace(key)
      close()
    }
  }
  function keyed(event: KeyboardEvent) {
    if (overlays.depth > layers) return
    const undo = shortcuts.pressed('edit.undo', event)
    if (undo || shortcuts.pressed('edit.redo', event) || shortcuts.pressed('edit.redo.alt', event)) {
      event.preventDefault()
      void (undo ? workspace.undoFileAction() : workspace.redoFileAction())
      return
    }
    if (chorded(event)) return
    if (event.key.length === 1 && event.key !== ' ') {
      event.preventDefault()
      paletteWords.words = (paletteWords.words ?? '') + event.key
      return
    }
    const way = wayOf(event.key)
    if (!way) return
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
    const from = motion.scaleGoal
    const { zoom, ease } = aimed(from, event)
    if (out) motion.zoom(pointOf(event), zoom / from, ease)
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
  <div class="under" style:clip-path="inset({barBottom}px 0 0)" aria-hidden="true" bind:this={under}>
    <div
      class="world"
      style:transform="translate({camera.x}px, {camera.y}px) scale({camera.zoom})"
      style:--overview-line={1 / restZoom}
      style:--overview-names={Math.min(unzoom, NAMES_MOST)}
      style:--overview-space-names={Math.min(unzoom, SPACE_NAMES_MOST)}
    >
      {#if cellsShown.length}
        <div class="bubbles" style:opacity={bubblesSeen ? 1 : 0} style:--scope-ms="{stillness() ? 0 : SCOPE_MS}ms">
          <Cells bind:this={bubbles} cells={cellsShown} inside={insideOf} />
        </div>
      {/if}
      {#each grounds as ground (ground.id)}
        <div
          class="ground"
          class:is-taking={ground.takes}
          style:--tint={ground.tint ?? 'var(--accent)'}
          transition:fade={{ duration: LAYER.fade }}
          use:tray={ground}
        ></div>
      {/each}
      {#each windows.slice(0, extras) as { slot, tab } (tab.id)}
        <span
          class="caption"
          style:translate="{slot.x - NAME_OVER}px {slot.y + slot.h + 8}px"
          style:width="calc({slot.w + 2 * NAME_OVER}px / var(--overview-names))"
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

    <p
      class="blank"
      bind:this={blank}
      hidden={windows.length > 0 || cellsShown.length > 1 || (all && workspace.sets.landing)}
    >
      {all ? 'No tabs open' : 'No tabs in this space'}
    </p>

    {#each windows as { slot, tab }, index (tab.id)}
      {@const face = faceOf(slot, tab)}
      {@const live = tab.id in asWindows}
      {@const copy = strip.get(tab.id)?.copy}
      <button
        class="orden-shade is-still window"
        class:is-at={at === tab.id}
        class:unsaved={isDraft(tab.note)}
        style:width="{slot.w}px"
        style:height="{slot.h}px"
        aria-label={spoken(tab)}
        title={tab.shown}
        data-captioned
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
        <span class="chip" aria-hidden="true" use:part={[tab.id, 'chip']}>
          {#if copy && !live}
            <span class="chip-copy" use:holding={copy}></span>
          {/if}
        </span>
        <span class="ring" style:--overview-line={1 / restZoom} aria-hidden="true" use:part={[tab.id, 'ring']}></span>
      </button>
      {#if index < extras}
        <button
          class="orden-press is-danger closer"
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
      {#if copy && live}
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
  .bubbles,
  .ground,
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
  .bubbles {
    transition: opacity var(--scope-ms) var(--ease-in-out);
  }
  .ground {
    border-radius: var(--radius-lg);
    background: color-mix(in srgb, var(--page) 50%, transparent);
    transition: background-color var(--dur-fast) var(--ease-out);
  }
  :global([data-theme='dark']) .ground {
    background: color-mix(in srgb, var(--text) 5%, transparent);
  }
  .ground.ground.is-taking {
    background: color-mix(in srgb, var(--tint) 14%, transparent);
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
    pointer-events: none;
  }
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
    color: var(--danger-word);
    background: var(--surface-2);
    box-shadow: 0 1px 3px rgb(0 0 0 / 0.22);
    transform: scale(1) translate(-50%, -50%);
    opacity: 0;
    pointer-events: none;
    --moves: transform var(--dur-fast) var(--ease-out);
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
  .closer.is-held {
    visibility: hidden;
  }
  .closer:focus-visible {
    color: color-mix(in srgb, var(--danger) 86%, var(--text-strong));
    background: linear-gradient(var(--surface-hover), var(--surface-hover)), var(--surface-2);
    transform: scale(1.18) translate(-50%, -50%);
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
