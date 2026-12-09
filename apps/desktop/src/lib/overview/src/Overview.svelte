<script lang="ts">
  import { tick as laidOut, untrack } from 'svelte'
  import { closeOnBack, chorded, overlays, Cross, retried, quietly } from '../../ui-kit/src/api'
  import { land as landSpring, resting as sprung, SHARE, spring, step } from '../../springs/src/api'
  import { stillness, keep, storedText } from '../../platform/src/api'
  import { zoomGlide } from '../../camera/src/api'
  import { trap } from '../../ui-controls/src/api'
  import {
    mayCarry,
    movingOf,
    spaceMoving,
    spaceSets,
    spacesFor,
    tabOverview,
    workspace,
  } from '../../workspace/src/api'
  import { TabMark } from '../../marks/src/api'
  import { webPages, whenLoaded } from '@orden/contracts'
  import { isDraft, type Tab } from '../../documents/src/api'
  import {
    aimed,
    boxToCanvas,
    type Camera,
    flownToward,
    lookingAt,
    pinched,
    type Point,
    showing,
    toCanvas,
    zoomedAt,
    moved as panned,
  } from './camera'
  import { isDrag, type Landing } from './drag'
  import { places, showsAllAtFirst } from './places.svelte'
  import { type Cell, cellAt } from './cells'
  import Cells from './Cells.svelte'
  import { boundsOf, boxOutline, holds, moved as shifted, type Outline, outlineOf } from './outline'
  import { canWriteAt } from '../../sharing/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { type Frame, panesIn } from '../../panes/src/api'
  import { faces } from './faces.svelte'
  import { type Corners, drawn, Flight, paneDrawn, type Pose } from './flight'
  import { keptAt, readsBefore, roomFor, settled, stripLanding, stripPlace } from './free'
  import { inRows, meets, packed, pushedAside } from './pack'
  import {
    around,
    type Box,
    fitOf,
    type Laid,
    lay,
    paneSizes,
    seamPath,
    seamsAmong,
    type Size,
    type Slot,
    WIDEST,
  } from './layout'
  import { marked, paneLookOf, shownBox, tabCopyOf } from './mirror'
  import { forgetLater, holdLater, later, laterFirst, letLaterGo } from './later'
  import { walk, wayOf } from './walk'
  import WindowFace from './WindowFace.svelte'
  import { READ_SCALE } from './previews'
  import { readsUp } from './reads'
  import { atOnce, costOf } from './warm'
  import { sizeOf as faceSize } from './faces'

  let shown = $state(false)
  let out = $state(false)
  let width = $state(window.innerWidth)
  let height = $state(window.innerHeight)
  const MARGIN = 56
  const ROW = 60
  let barBottom = $state(0)
  function barOf(): number {
    const bar = document.querySelector('header[data-chrome="top"]')?.getBoundingClientRect()
    return bar && bar.height > 0 ? Math.max(0, bar.bottom) : 0
  }
  const roomTop = $derived((barBottom > 0 ? barBottom : ROW) + MARGIN / 2)
  let panes = $state<Record<string, { w: number; h: number }>>({})
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- written as the layer comes up, read once a frame
  const panesAsWindows = new Map<
    string,
    { pane: string; node: HTMLElement; box: DOMRect; head: number; corners: Corners }
  >()
  let asPanes = $state<Record<string, true>>({})
  let tabsAsDrawn = $state<Record<string, HTMLElement>>({})
  let ridersDrawn = $state<Record<string, HTMLElement>>({})
  const frame = $derived(workspace.panes.frame)
  const screenRoom = $derived<Box>({
    x: MARGIN,
    y: roomTop,
    w: Math.max(width - 2 * MARGIN, 200),
    h: Math.max(height - roomTop - MARGIN, 160),
  })
  const spaceKey = $derived(workspace.activeSpaceId ?? 'global')
  const room = $derived<Box>(places.at(spaceKey) ?? { x: 0, y: 0, w: screenRoom.w, h: screenRoom.h })
  let camera = $state<Camera>({ x: 0, y: 0, zoom: 1 })
  let readZoom = $state(1)
  let unmoved = false
  function lookAtAll() {
    landFlight()
    placeNew([spaceKey])
    places.place(spaceKey, { w: screenRoom.w, h: screenRoom.h })
    camera = lookingAt(wholeOf(cellBoxes), screenRoom)
    if (started) readZoom = camera.zoom
  }
  const wholeOf = (cells: readonly Cell[]): Box =>
    around(cells.flatMap(({ key }) => outlineAt(key) ?? []).map(boundsOf)) ?? room
  const CELLS_APART = 4
  let nameFont = ''
  let measurer: CanvasRenderingContext2D | null = null
  function fontOfNames(): string {
    const style = getComputedStyle(document.documentElement)
    const size = parseFloat(style.getPropertyValue('--text-base')) || 13
    const weight = style.getPropertyValue('--weight-strong').trim() || '600'
    return `${weight} ${size * NAME_SIZE}px ${getComputedStyle(document.body).fontFamily}`
  }
  function nameWide(key: string): number {
    const said = workspace.spaces.find((space) => space.id === key)?.name ?? ''
    measurer ??= document.createElement('canvas').getContext('2d')
    if (measurer) measurer.font = nameFont
    const wide = measurer && nameFont ? measurer.measureText(said).width : said.length * 13
    return wide * SPACE_NAMES_MOST
  }
  const outlineFor = (key: string, boxes: readonly Box[]): Outline | null =>
    outlineOf(boxes.map(captioned), NAME_ROOM, nameWide(key))
  function outlineAt(key: string): Outline | null {
    const inside = resting.filter((slot) => cellOf.get(slot.id) === key && !heldIds.has(slot.id))
    if (inside.length) return outlineFor(key, inside)
    return outlineOf([standIn(placeOf(key))], NAME_ROOM, nameWide(key))
  }
  function cellAlone(key: string): Outline | null {
    const panesOf = frameOf(key)
    if (!panesOf) return null
    const corner = { x: 0, y: 0, w: screenRoom.w, h: screenRoom.h }
    const slots = lay(panesOf, corner, laying, scale).slots
    if (slots.length) return outlineFor(key, slots)
    return outlineOf([standIn(corner)], NAME_ROOM, nameWide(key))
  }
  function standIn(place: Box): Box {
    const w = (place.w * WIDEST) / 2
    const h = (w * place.h) / Math.max(place.w, 1)
    return { x: place.x + (place.w - w) / 2, y: place.y + (place.h - h) / 2, w, h }
  }
  const placeOf = (key: string): Box => (key === spaceKey ? room : (places.at(key) ?? room))
  function packedPlaces(keys: readonly string[], taken: readonly Outline[], middle: Point) {
    const cells = keys.flatMap((key) => {
      const outline = cellAlone(key)
      return outline ? [{ key, outline }] : []
    })
    const spots = packed(cells, CELLS_APART, taken, middle, screenRoom.w / screenRoom.h)
    const out: Record<string, Box> = {}
    for (const { key } of cells) {
      const spot = spots[key]
      if (spot) out[key] = { x: spot.x, y: spot.y, w: screenRoom.w, h: screenRoom.h }
    }
    return out
  }
  function placeNew(keys: readonly string[]) {
    const fresh = keys.filter((key) => !places.at(key))
    if (!fresh.length) return
    const known = new Set(cellBoxes.map((one) => one.key))
    const taken = Object.entries(places.every()).map(
      ([key, place]) => (known.has(key) ? outlineAt(key) : null) ?? boxOutline(place),
    )
    const whole = around(taken.map(boundsOf))
    const middle = whole
      ? { x: whole.x + whole.w / 2, y: whole.y + whole.h / 2 }
      : { x: screenRoom.w / 2, y: screenRoom.h / 2 }
    places.arrange(packedPlaces(fresh, taken, middle))
  }
  function sortedPlaces(keys: readonly string[]): Record<string, Box> {
    const rank = (key: string) => workspace.shownSpaces.findIndex((space) => space.id === key)
    const cells = [...keys]
      .sort((a, b) => rank(a) - rank(b))
      .flatMap((key) => {
        const outline = cellAlone(key)
        return outline ? [{ key, box: boundsOf(outline) }] : []
      })
    const spots = inRows(
      cells.map((one) => one.box),
      CELLS_APART,
      screenRoom,
    )
    const out: Record<string, Box> = {}
    for (const [index, { key, box }] of cells.entries()) {
      const spot = spots[index] ?? { x: 0, y: 0 }
      out[key] = { x: spot.x - box.x, y: spot.y - box.y, w: screenRoom.w, h: screenRoom.h }
    }
    return out
  }
  const byHand = () => places.byHand
  function arrange(keys: readonly string[]) {
    if (byHand()) placeNew(keys)
    else places.tidy(sortedPlaces(keys))
    for (const key of keys) places.place(key, { w: screenRoom.w, h: screenRoom.h })
  }
  async function tidy() {
    places.tidy()
    arrange(shownKeys)
    await laidOut()
    flyTo(lookingAt(wholeOf(cellBoxes), screenRoom))
  }
  let flyGoal: Camera | null = null
  let flyFrame = 0
  let flyLast = 0
  let landedFly: (() => void) | null = null
  function flyTo(goal: Camera, reads = true, then: (() => void) | null = null) {
    if (reads) readZoom = goal.zoom
    restZoom = goal.zoom
    landedFly = then
    if (stillness()) {
      camera = goal
      landedFly = null
      then?.()
      return
    }
    flyGoal = goal
    if (flyFrame) return
    flyLast = performance.now()
    flyFrame = requestAnimationFrame(flying)
  }
  function flying(now: number) {
    const goal = flyGoal
    if (!goal) return (flyFrame = 0)
    const step = flownToward(camera, goal, (now - flyLast) / 1000)
    flyLast = now
    camera = step.camera
    if (step.there) {
      flyGoal = null
      flyFrame = 0
      const then = landedFly
      landedFly = null
      then?.()
    } else flyFrame = requestAnimationFrame(flying)
  }
  function landFlight() {
    landedFly = null
    flyGoal = null
    cancelAnimationFrame(flyFrame)
    flyFrame = 0
  }
  function handTakes() {
    unmoved = false
    landFlight()
  }
  const NAMES_MOST = 2.5
  const SPACE_NAMES_MOST = 2
  const NAME_SIZE = 1.6
  const NAME_ROOM = 72
  const CAPTION_ROOM = 8 + 20 * NAMES_MOST
  const frameOf = (key: string): Frame | null => (key === spaceKey ? frame : (sets?.frameOf(key) ?? null))
  const laidSizes = $derived.by(() => {
    const whole = { w: width, h: Math.max(1, height - barBottom) }
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- made afresh by the derived, never changed after
    const out = new Map<string, Size>()
    for (const key of shownKeys) {
      const one = frameOf(key)
      if (one) for (const [id, size] of paneSizes(one, whole)) out.set(id, size)
    }
    return out
  })
  const seen = (box: Size | null | undefined): box is Size => !!box && box.w > 0 && box.h > 0
  function sizeOf(paneId: string): Size | null {
    const kept = panes[paneId]
    if (seen(kept)) return kept
    const measured = shownBox(paneId)
    const box = measured && { w: measured.width, h: measured.height }
    return seen(box) ? box : (laidSizes.get(paneId) ?? null)
  }
  const shapeOf = (paneId: string): number => {
    const size = sizeOf(paneId)
    return size ? size.w / size.h : 16 / 10
  }
  const frontOf = $derived.by(() => {
    if (!tabOverview.open && !shown) return new Map<string, string | null>()
    const fronts = shownKeys.flatMap((key) => {
      const one = frameOf(key)
      return one ? panesIn(one).map((pane) => [pane.id, pane.activeTabId] as const) : []
    })
    return new Map(fronts)
  })
  const onStrip = (id: string) => !byId.get(id)?.essential
  function tabsOf(paneId: string): string[] {
    const strip = workspace.tabsIn(paneId).map((tab) => tab.id)
    const front = frontOf.get(paneId)
    if (!front || strip.includes(front) || byId.get(front)?.paneId !== paneId) return strip
    return [front, ...strip]
  }
  const laying = { tabsOf, shapeOf, sizeOf, named: CAPTION_ROOM }
  const scale = $derived.by(() => {
    const room = { x: 0, y: 0, w: screenRoom.w, h: screenRoom.h }
    return shownKeys.reduce((least, key) => {
      const one = frameOf(key)
      return one ? Math.min(least, fitOf(one, room, laying)) : least
    }, Number.POSITIVE_INFINITY)
  })
  places.own(workspace.windowSlot)
  const ALL = 'orden:overview-spaces'
  let all = $state(showsAllAtFirst(storedText(ALL)))
  let fading = $state<readonly string[]>([])
  let bubblesSeen = $state(untrack(() => all))
  const SCOPE_MS = 420
  async function showAll(on: boolean) {
    if (on === all) return
    keep(ALL, on ? 'all' : 'this')
    unmoved = false
    if (on) {
      fading = []
      all = true
      await laidOut()
      requestAnimationFrame(() => (bubblesSeen = true))
      flyTo(lookingAt(wholeOf(cellBoxes), screenRoom), false)
      return
    }
    fading = shownKeys.filter((key) => key !== spaceKey)
    all = false
    bubblesSeen = false
    aimAll()
    const own = cellBoxes.filter((one) => one.key === spaceKey)
    flyTo(lookingAt(wholeOf(own), screenRoom), false, () => (fading = []))
  }
  let sets = $state<{ frameOf: (key: string) => Frame | null } | null>(null)
  $effect(() => {
    if (shown && !sets) return whenLoaded(spaceSets, (one) => (sets = one.sets))
  })
  const shownKeys = $derived.by((): string[] => {
    const others = sets && workspace.activeSpaceId ? workspace.shownSpaces : []
    const keys = others
      .map((one) => one.id)
      .filter((key) => key !== spaceKey && sets?.frameOf(key) && (all || fading.includes(key)))
    return [spaceKey, ...keys]
  })
  $effect(() => {
    const keys = shownKeys
    untrack(() => {
      const before = shown ? places.at(spaceKey) : null
      if (byHand()) {
        arrange(keys)
        apartAll()
      } else if (shown) arrange(keys)
      const after = places.at(spaceKey)
      if (before && after && (before.x !== after.x || before.y !== after.y)) {
        const dx = before.x - after.x
        const dy = before.y - after.y
        places.arrange(
          Object.fromEntries(
            Object.entries(places.every()).map(([key, box]) => [key, { ...box, x: box.x + dx, y: box.y + dy }]),
          ),
        )
      }
      if (unmoved && shown && out) lookAtAll()
    })
  })
  function apartAll() {
    const taken: Outline[] = []
    const order = [...cellBoxes].sort((a, b) => Number(b.key === spaceKey) - Number(a.key === spaceKey))
    for (const { key } of order) {
      const outline = outlineAt(key)
      if (!outline) continue
      if (!taken.some((one) => meets(one, outline, CELLS_APART))) {
        taken.push(outline)
        continue
      }
      const box = boundsOf(outline)
      const middle = { x: box.x + box.w / 2, y: box.y + box.h / 2 }
      const spot = packed([{ key, outline }], CELLS_APART, taken, middle)[key]
      if (!spot) continue
      shiftSpace(key, spot.x, spot.y)
      taken.push(shifted(outline, spot.x, spot.y))
    }
  }
  let held = $state<{
    id: string
    fx: number
    fy: number
    box: Box | null
    landing: (Landing & { kind: 'space' }) | null
    from: string
    goes: readonly string[]
    with: readonly { id: string; dx: number; dy: number; w: number; h: number }[]
  } | null>(null)
  let chosen = $state<readonly string[]>([])
  const heldBoxes = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- made afresh by the derived, never changed after
    const boxes = new Map<string, Box>()
    const box = held?.box
    if (!held || !box) return boxes
    boxes.set(held.id, box)
    for (const one of held.with) boxes.set(one.id, { x: box.x + one.dx, y: box.y + one.dy, w: one.w, h: one.h })
    return boxes
  })
  const heldIds = $derived<ReadonlySet<string>>(new Set(held ? [held.id, ...held.with.map((one) => one.id)] : []))
  const gridCells = $derived(
    shownKeys.flatMap((key) => {
      const own = key === spaceKey
      const panesOf = own ? frame : sets?.frameOf(key)
      if (!panesOf) return []
      const place = placeOf(key)
      return [
        {
          key,
          frame: panesOf,
          slots: lay(panesOf, place, laying, scale).slots,
        },
      ]
    }),
  )
  const resting = $derived.by(() => {
    const put = places.windows
    const all = gridCells.flatMap((one) => one.slots)
    const lying = all.map((slot) => {
      const box = put[slot.id]
      return box ? keptAt(slot, box) : slot
    })
    return settled(lying, new Set(all.filter((one) => put[one.id]).map((one) => one.id)), 0, false)
  })
  const cellOf = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- made afresh by the derived, never changed after
    const map = new Map(gridCells.flatMap((one) => one.slots.map((slot) => [slot.id, one.key] as const)))
    const landing = held?.landing
    if (landing?.kind === 'space') for (const id of heldIds) map.set(id, landing.key)
    return map
  })
  const slots = $derived.by((): Slot[] => {
    const id = held?.id
    const key = id ? cellOf.get(id) : undefined
    const made = heldBoxes.size && id ? roomFor(resting, heldBoxes, (one) => cellOf.get(one) === key) : resting
    if (!Object.keys(aside).length) return made
    return made.map((slot) => {
      const by = offsetOf(cellOf.get(slot.id) ?? '')
      return by ? { ...slot, x: slot.x + by.x, y: slot.y + by.y } : slot
    })
  })
  let aside = $state<Record<string, Point>>({})
  const offsetOf = (key: string): Point | null => aside[key] ?? null
  const laid = $derived({
    slots,
    seams: gridCells.flatMap((one) =>
      seamsAmong(
        one.frame,
        slots.filter((slot) => cellOf.get(slot.id) === one.key && !heldIds.has(slot.id)),
      ),
    ),
  })
  const cellBoxes = $derived<Cell[]>(
    gridCells.map((one) => {
      const inside = resting.filter((slot) => cellOf.get(slot.id) === one.key && !heldIds.has(slot.id))
      const from = resting.filter((slot) => heldIds.has(slot.id) && one.slots.some((own) => own.id === slot.id))
      const lying = around(inside) ?? around(from)
      return { key: one.key, box: lying ? captioned(lying) : standIn(placeOf(one.key)) }
    }),
  )
  const cellsShown = $derived(
    all || fading.length
      ? cellBoxes.map((one) => ({
          key: one.key,
          name: workspace.spaces.find((space) => space.id === one.key)?.name ?? '',
          tint: workspace.tintFor(one.key),
          on: one.key === spaceKey,
        }))
      : [],
  )
  const byId = $derived(new Map(workspace.tabs.map((tab) => [tab.id, tab])))
  const slotOf = $derived(new Map(laid.slots.map((slot) => [slot.id, slot])))
  let restZoom = $state(1)
  const ZOOM_RESTS = 120
  $effect(() => {
    const zoom = camera.zoom
    if (zoom === untrack(() => restZoom) || flyGoal) return
    if (stillness()) {
      restZoom = zoom
      return
    }
    const rest = setTimeout(() => (restZoom = zoom), ZOOM_RESTS)
    return () => clearTimeout(rest)
  })
  const unzoom = $derived(Math.max(1, 1 / restZoom))
  const windows = $derived(
    laid.slots.flatMap((slot) => {
      const tab = byId.get(slot.id)
      return tab ? [{ slot, tab }] : []
    }),
  )
  function faceOf(slot: Slot, tab: Tab) {
    const by = readZoom / READ_SCALE
    if (readsUp(tab)) return { w: slot.w * by, h: slot.h * by }
    const pane = panes[slot.paneId]
    if (pane && pane.w > 0) return { w: pane.w, h: pane.w * (slot.h / slot.w) }
    return { w: slot.w * 3, h: slot.h * 3 }
  }
  const captioned = (box: Box): Box => ({ ...box, h: box.h + CAPTION_ROOM })
  const CAPTION_NEAR = 60
  const CLOSER_NEAR = 0.5
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- written once a frame, never rendered
  const flights = new Map<string, Flight>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- written once a frame, never rendered
  const elements = new Map<string, { window: HTMLElement; face: HTMLElement; chip: HTMLElement; ring: HTMLElement }>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- written once a frame, never rendered
  const captions = new Map<string, HTMLElement>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- written once a frame, never rendered
  const closers = new Map<string, HTMLElement>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read once a frame, never rendered
  const arrived = new Set<string>()
  function insideOf(key: string): Box[] {
    const boxes: Box[] = []
    for (const slot of laid.slots) {
      if (heldIds.has(slot.id) || cellOf.get(slot.id) !== key) continue
      const pose = arrived.has(slot.id) ? flights.get(slot.id)?.pose : null
      boxes.push(captioned(pose ? { x: pose.x, y: pose.y, w: pose.w, h: pose.h } : slot))
    }
    if (boxes.length || laid.slots.some((slot) => cellOf.get(slot.id) === key)) return boxes
    const empty = standIn(placeOf(key))
    const by = offsetOf(key)
    return [by ? { ...empty, x: empty.x + by.x, y: empty.y + by.y } : empty]
  }
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read before the overview is drawn, never rendered
  const stripRead = new Map<string, DOMRect>()
  const stripBox = (id: string): DOMRect | undefined =>
    started ? marked('box', id)?.getBoundingClientRect() : stripRead.get(id)
  function homeOf(tab: Tab, slot: Slot): Pose {
    if (workspace.panes.at(tab.paneId)?.activeTabId === tab.id) {
      const laidOut = panesAsWindows.get(tab.id)
      const box = laidOut
        ? new DOMRect(laidOut.box.x, laidOut.box.y + laidOut.head, laidOut.box.width, laidOut.box.height - laidOut.head)
        : shownBox(tab.paneId)
      if (box && box.width > 0) {
        rides(tab.id, box)
        return onCanvas(box, 0)
      }
    }
    riders.delete(tab.id)
    const chip = stripBox(tab.id)
    if (chip && chip.width > 0 && chip.right > 0 && chip.left < width) return onCanvas(chip, 1)
    return { ...lifted(slot), alpha: 0 }
  }
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read once a frame, never rendered
  const riders = new Map<string, { dx: number; dy: number; width: number }>()
  function rides(id: string, box: DOMRect) {
    const chip = stripBox(id)
    if (!chip || chip.width <= 0) return void riders.delete(id)
    riders.set(id, { dx: chip.x - box.x, dy: chip.y - box.y, width: box.width })
  }
  function onCanvas(box: DOMRect, tab: number): Pose {
    const { x, y, w, h } = boxToCanvas(camera, { x: box.x, y: box.y, w: box.width, h: box.height })
    return { x, y, w, h, tab, alpha: 1 }
  }
  const lying = (slot: Slot): Pose => ({
    x: slot.x,
    y: slot.y,
    w: slot.w,
    h: slot.h,
    tab: 0,
    alpha: 1,
  })
  function lifted(slot: Slot): Pose {
    const less = 0.9
    return {
      x: slot.x + (slot.w * (1 - less)) / 2,
      y: slot.y + (slot.h * (1 - less)) / 2,
      w: slot.w * less,
      h: slot.h * less,
      tab: 0,
      alpha: 0,
    }
  }
  let at = $state<string | null>(null)
  let frameAsked = 0
  let last = 0
  const LONGEST_FRAME = 1 / 30
  let entered = 0
  let stood = true
  const STANDS = 100
  function fly() {
    if (frameAsked) return
    last = performance.now()
    frameAsked = requestAnimationFrame(tick)
  }
  let bubbles = $state<{ wake: () => void }>()
  function tick(now: number) {
    frameAsked = 0
    bubbles?.wake()
    if (!started && !stood && now - entered < STANDS) {
      last = now
      frameAsked = requestAnimationFrame(tick)
      return
    }
    const seconds = started ? Math.min(Math.max(0, (now - last) / 1000), LONGEST_FRAME) : 0
    last = now
    if (!started) begin()
    opening.to = out ? 1 : 0
    step(opening, seconds)
    opened(opening.at)
    let moving = !sprung(opening)
    for (const [id, flight] of flights) {
      if (!flight.step(seconds)) moving = true
      else if (out) arrived.add(id)
      if (heldIds.has(id)) follow(id)
      else paint(id)
    }
    awayFromStrip()
    if (moving) frameAsked = requestAnimationFrame(tick)
    else {
      landSpring(opening)
      opened(opening.at)
      landed()
      if (!out) gone()
    }
  }
  let onTheWay = $state(false)
  let extras = $state(0)
  let faced = $state(0)
  let facesFly = $state(false)
  $effect(() => {
    if (onTheWay) {
      facesFly = true
      return
    }
    const after = requestAnimationFrame(() => (facesFly = false))
    return () => cancelAnimationFrame(after)
  })
  const stageSize = $derived.by(() => {
    const boxes = Object.values(panes).filter((one) => one.w > 0 && one.h > 0)
    const widest = boxes.sort((a, b) => b.w * b.h - a.w * a.h)[0]
    return { w: Math.round(widest?.w ?? 1200), h: Math.round(widest?.h ?? 800) }
  })
  function landed() {
    if (!onTheWay) return
    onTheWay = false
    for (const [id, one] of panesAsWindows) {
      const pose = flights.get(id)?.pose
      if (pose) movePane(id, pose)
      else putBack(one.node)
    }
    for (const id of flights.keys()) paint(id)
  }
  function stackOf(id: string): string {
    if (heldIds.has(id)) return 'calc(var(--z-bar) - 1)'
    return id === workspace.activeTabId ? 'var(--z-float)' : 'var(--z-popover)'
  }
  const opening = spring(0, SHARE)
  let canvasNode = $state<HTMLElement>()
  let top = $state<HTMLElement>()
  let under = $state<HTMLElement>()
  let blank = $state<HTMLElement>()
  let bar: HTMLElement | null = null
  let dimmed: HTMLElement[] = []
  let slides: HTMLElement[] = []
  function opensOf() {
    dimmed = [
      ...document.querySelectorAll<HTMLElement>(
        "header[data-chrome='top'] :is(button, [role='button']), [data-side-toggle], [data-pane]:has(> .card > .here)",
      ),
    ]
    slides = [...document.querySelectorAll<HTMLElement>("[data-chrome='start'], [data-chrome='end']")]
    bar = document.querySelector<HTMLElement>("header[data-chrome='top']")
  }
  function opened(at: number) {
    const open = Math.round(at * 1000) / 1000
    const value = String(open)
    for (const one of dimmed) one.style.setProperty('--overview-open', value)
    for (const one of slides) one.style.translate = `${(one.dataset.chrome === 'end' ? 100 : -100) * open}% 0`
    if (under) under.style.opacity = value
    if (blank) blank.style.opacity = value
    if (top) {
      top.style.opacity = value
      top.style.translate = `-50% calc(-50% + ${(1 - open) * -8}px)`
    }
    bar?.style.setProperty('--overview-bar', value)
  }
  let started = true
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read once a frame, never rendered
  const homes = new Map<string, Pose>()
  const NEAR = 14
  function fromHome(id: string): number | null {
    const home = homes.get(id)
    const pose = flights.get(id)?.pose
    if (!home || !pose || home.alpha < 0.5) return null
    const off =
      Math.abs(pose.x - home.x) + Math.abs(pose.y - home.y) + Math.abs(pose.w - home.w) + Math.abs(pose.h - home.h)
    return off * camera.zoom
  }
  function awayFromStrip() {
    if (!started) return
    const away: string[] = []
    const lifted: string[] = []
    for (const id of flights.keys()) {
      const home = homes.get(id)
      const off = out ? null : fromHome(id)
      const gone = off === null || off >= NEAR
      if (home && home.alpha > 0.5 && home.tab < 0.5) {
        const pane = byId.get(id)?.paneId
        if (gone && pane && !movesAsWindow(id)) lifted.push(pane)
      }
      if (gone) away.push(id)
    }
    if (away.join(' ') !== tabOverview.out.join(' ')) tabOverview.out = away
    if (lifted.join(' ') !== tabOverview.lifted.join(' ')) tabOverview.lifted = lifted
  }
  function begin() {
    letLaterGo()
    started = true
    onTheWay = true
    document.documentElement.dataset.overview = 'slide'
    readZoom = camera.zoom
    opensOf()
    for (const id of flights.keys()) paint(id)
  }
  function paint(id: string) {
    const flight = flights.get(id)
    const parts = elements.get(id)
    const slot = slotOf.get(id)
    if (!flight || !parts || !slot) return
    const pose = flight.pose
    const styles = drawn(pose, slot.w, slot.h, corner, camera)
    const home = started ? (out ? null : fromHome(id)) : 0
    if (home !== null && home < NEAR) styles.window.opacity = String(Number(styles.window.opacity) * (home / NEAR))
    Object.assign(parts.window.style, styles.window)
    const tab = byId.get(id)
    if (tab && movesAsWindow(id) && readsUp(tab)) styles.face.opacity = String(Number(styles.face.opacity) * opening.at)
    Object.assign(parts.face.style, styles.face)
    Object.assign(parts.chip.style, styles.chip)
    const lift = opening.at
    parts.window.style.boxShadow = heldIds.has(id)
      ? ''
      : `0 ${24 * lift}px ${64 * lift}px ${-12 * lift}px rgb(0 0 0 / 0.26)`
    parts.ring.style.setProperty('--overview-open', String(opening.at))
    parts.ring.style.setProperty('--flight-x', String(slot.w / Math.max(pose.w, 1)))
    parts.ring.style.setProperty('--flight-y', String(slot.h / Math.max(pose.h, 1)))
    paintRider(id, home)
    if (started) movePane(id, pose)
    const off =
      Math.abs(pose.x - slot.x) + Math.abs(pose.y - slot.y) + Math.abs(pose.w - slot.w) + Math.abs(pose.h - slot.h)
    const near = Math.max(0, 1 - off / CAPTION_NEAR) * Math.max(0, 1 - pose.tab * 3) * pose.alpha
    const caption = captions.get(id)
    if (caption) caption.style.opacity = String(near)
    const closer = closers.get(id)
    if (!closer) return
    const cornerY = camera.y + slot.y * camera.zoom
    closer.style.setProperty('--near', String(near))
    closer.style.translate = `${camera.x + (slot.x + slot.w) * camera.zoom}px ${cornerY}px`
    closer.style.visibility = cornerY < barBottom ? 'hidden' : ''
    closer.classList.toggle('is-away', near < CLOSER_NEAR)
  }
  function paintRider(id: string, near: number | null = null) {
    const node = riderNodes.get(id)
    if (!node) return
    const at = riders.get(id)
    const pose = flights.get(id)?.pose
    const slot = slotOf.get(id)
    const home = homes.get(id)
    if (!at || !pose || !slot || !home || home.tab >= 0.5 || home.alpha < 0.5) {
      node.style.opacity = '0'
      return
    }
    const scale = (pose.w * camera.zoom) / Math.max(at.width, 1)
    const x = camera.x + pose.x * camera.zoom + at.dx * scale
    const y = camera.y + pose.y * camera.zoom + at.dy * scale
    const span = home.w - slot.w
    const down = Math.abs(span) > 1 ? (home.w - pose.w) / span : opening.at
    let alpha = Math.min(1, Math.max(0, 1 - down / 0.6)) * pose.alpha
    if (near !== null && near < NEAR) alpha *= near / NEAR
    node.style.transform = `translate(${x}px, ${y}px) scale(${scale})`
    node.style.opacity = String(alpha)
  }
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- written once a frame, never rendered
  const riderNodes = new Map<string, HTMLElement>()
  function riding(node: HTMLElement, id: string) {
    const copy = ridersDrawn[id]
    if (copy) node.replaceChildren(copy)
    riderNodes.set(id, node)
    paintRider(id, started ? null : 0)
    return {
      destroy() {
        if (riderNodes.get(id) === node) riderNodes.delete(id)
      },
    }
  }
  function movesAsWindow(id: string): boolean {
    const pane = byId.get(id)?.paneId
    return panesAsWindows.has(id) && !!pane && workspace.panes.at(pane)?.activeTabId === id
  }
  function movePane(id: string, pose: Pose) {
    const one = panesAsWindows.get(id)
    if (!one) return
    if (!movesAsWindow(id)) return putBack(one.node)
    const styles = paneDrawn(pose, camera, one.box, one.head, corner, opening.at, one.corners)
    Object.assign(one.node.style, styles, {
      transformOrigin: '0 0',
      zIndex: stackOf(id),
      pointerEvents: 'none',
    })
  }
  $effect(() => {
    const looking = { ...camera }
    untrack(() => {
      if (!shown || !started || looking.zoom <= 0) return
      for (const id of flights.keys()) paint(id)
    })
  })
  const PANE_STYLES = ['transform', 'transform-origin', 'clip-path', 'opacity', 'z-index', 'pointer-events']
  function putBack(node: HTMLElement) {
    for (const name of PANE_STYLES) node.style.removeProperty(name)
  }
  function frontsNow(): string[] {
    const moved: string[] = []
    for (const [id, one] of [...panesAsWindows]) {
      const front = workspace.panes.at(one.pane)?.activeTabId
      if (!front || front === id || panesAsWindows.has(front) || !flights.has(front)) continue
      panesAsWindows.delete(id)
      panesAsWindows.set(front, one)
      moved.push(id, front)
    }
    if (!moved.length) return moved
    asPanes = Object.fromEntries([...panesAsWindows.keys()].map((id) => [id, true as const]))
    const copies = Object.entries({ ...tabsAsDrawn, ...ridersDrawn })
    tabsAsDrawn = Object.fromEntries(copies.filter(([id]) => !panesAsWindows.has(id)))
    ridersDrawn = Object.fromEntries(copies.filter(([id]) => panesAsWindows.has(id)))
    return moved
  }
  function aimAll() {
    const fronts = frontsNow()
    const hands = untrack(() => heldIds)
    const pushed = untrack(() => aside)
    for (const { slot, tab } of untrack(() => windows)) {
      if (hands.has(tab.id)) continue
      const flight = flights.get(tab.id)
      if (out) {
        const leaving = fading.includes(cellOf.get(tab.id) ?? '')
        flight?.aim(leaving ? { ...lying(slot), alpha: 0 } : lying(slot), camera.zoom)
        if (pushed[cellOf.get(tab.id) ?? '']) flight?.land()
      } else {
        const home = homeOf(tab, slot)
        homes.set(tab.id, home)
        flight?.aim(home, camera.zoom)
      }
    }
    if (started) for (const id of fronts) paint(id)
    if (stillness()) {
      if (!started) begin()
      opening.to = out ? 1 : 0
      landSpring(opening)
      opened(opening.at)
      for (const [id, flight] of flights) {
        flight.land()
        if (out) arrived.add(id)
        paint(id)
      }
      awayFromStrip()
      landed()
      if (!out) gone()
      return
    }
    fly()
  }
  const NO_FACE = { html: null, shot: null, w: 0, h: 0, at: 0 }
  let corner = 0
  const cardCorner = (): number =>
    parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--card-radius')) || 0
  function cornersOf(node: HTMLElement): Corners {
    const style = getComputedStyle(node)
    const of = (one: string) => parseFloat(one) || 0
    return [
      of(style.borderTopLeftRadius),
      of(style.borderTopRightRadius),
      of(style.borderBottomRightRadius),
      of(style.borderBottomLeftRadius),
    ]
  }
  function enter() {
    const again = shown
    priming = false
    if (!again) {
      entered = performance.now()
      holdLater()
      const holding = webPages().holdStill()
      stood = holding === null
      void holding?.finally(() => (stood = true))
      corner = cardCorner()
      barBottom = barOf()
      nameFont = fontOfNames()
      stripRead.clear()
      for (const tab of workspace.tabs) {
        const box = marked('box', tab.id)?.getBoundingClientRect()
        if (box) stripRead.set(tab.id, box)
      }
      places.recall(workspace.tabs)
      started = false
      void faces.read()
      measure()
      arrange(shownKeys)
      lookAtAll()
      restZoom = camera.zoom
      unmoved = true
      panesAsWindows.clear()
      riders.clear()
      later(deckOne)
      const asWindows: Record<string, true> = {}
      for (const pane of workspace.panes.all) {
        const tab = pane.activeTabId ? byId.get(pane.activeTabId) : undefined
        if (!tab) continue
        const node = marked('pane', pane.id)
        const box = node?.getBoundingClientRect()
        if (!node || !box || box.width <= 0 || box.height <= 0) continue
        const head = node.querySelector(':scope > .head')?.getBoundingClientRect().height ?? 0
        panesAsWindows.set(tab.id, { pane: pane.id, node, box, head, corners: cornersOf(node) })
        asWindows[tab.id] = true
        const seen = new DOMRect(box.x, box.y + head, box.width, box.height - head)
        later(() => faces.take(pane.id, tab, seen))
      }
      asPanes = asWindows
      faced = atOnce(
        untrack(() => windows).map(({ tab }) =>
          asWindows[tab.id] && !readsUp(tab) ? 0 : costOf(tab, faceSize(faces.of(tab.id) ?? NO_FACE)),
        ),
      )
      const inherited = new Map<Element, string>()
      const riderCopies: Record<string, HTMLElement> = {}
      for (const id of Object.keys(asWindows)) {
        const copy = tabCopyOf(id, inherited)
        if (copy) riderCopies[id] = copy
      }
      ridersDrawn = riderCopies
      tabsAsDrawn = {}
      for (const tab of workspace.tabs)
        if (!asWindows[tab.id])
          later(() => {
            if (!shown) return
            const copy = tabCopyOf(tab.id, inherited)
            if (!copy) return
            if (panesAsWindows.has(tab.id)) ridersDrawn = { ...ridersDrawn, [tab.id]: copy }
            else tabsAsDrawn = { ...tabsAsDrawn, [tab.id]: copy }
          })
      at = workspace.activeTabId
      homes.clear()
    }
    shown = true
    out = true
    if (again) {
      onTheWay = true
      aimAll()
    } else if (!untrack(() => windows.length)) void laidOut().then(standsEmpty)
  }
  function standsEmpty() {
    if (!shown || !out || flights.size) return
    onTheWay = true
    aimAll()
  }
  function measure() {
    const measured: Record<string, { w: number; h: number }> = {}
    for (const pane of workspace.panes.all) {
      const box = shownBox(pane.id)
      if (box) measured[pane.id] = { w: box.width, h: box.height }
    }
    panes = measured
  }
  $effect(() => arrivedIn(spaceKey))
  function arrivedIn(space: string) {
    if (space && untrack(() => shown && out)) untrack(lookAtAll)
  }
  function leave() {
    held = null
    pressed = null
    carrying = null
    aside = {}
    touching.clear()
    panning = false
    chosen = []
    zoomer.finish()
    out = false
    arrived.clear()
    if (started) onTheWay = true
    aimAll()
  }
  function deckOne() {
    extras = extras + 1 < windows.length ? extras + 1 : Infinity
    if (extras < Infinity) laterFirst(deckOne)
  }
  function gone() {
    landFlight()
    forgetLater()
    over = null
    extras = 0
    faced = 0
    homes.clear()
    shown = false
    flights.clear()
    for (const { node } of panesAsWindows.values()) putBack(node)
    panesAsWindows.clear()
    asPanes = {}
    tabsAsDrawn = {}
    ridersDrawn = {}
    riders.clear()
    tabOverview.out = []
    tabOverview.lifted = []
    delete document.documentElement.dataset.overview
    void webPages().letGo()
    for (const one of dimmed) one.style.removeProperty('--overview-open')
    for (const one of slides) one.style.removeProperty('translate')
    bar?.style.removeProperty('--overview-bar')
    bar = null
    dimmed = []
    slides = []
  }
  const close = () => (tabOverview.open = false)
  const PRIMED = { calm: 10, still: 40, most: 5000 }
  let priming = $state(false)
  let primerShot = $state<string | null>(null)
  let primerPlain = $state<string | null>(null)
  async function primerPicture(type: string): Promise<string | null> {
    if (typeof OffscreenCanvas !== 'function') return null
    const board = new OffscreenCanvas(1600, 1000)
    const pen = board.getContext('2d')
    if (!pen) return null
    const style = getComputedStyle(document.documentElement)
    pen.fillStyle = style.getPropertyValue('--bg').trim()
    pen.fillRect(0, 0, board.width, board.height)
    pen.fillStyle = style.getPropertyValue('--accent').trim()
    pen.fillRect(0, 0, board.width, board.height / 4)
    pen.fillStyle = style.getPropertyValue('--text').trim()
    pen.font = '40px sans-serif'
    for (let row = 1; row < 16; row++) pen.fillText('A page as its picture shows it', 40, row * 60)
    const made = await board.convertToBlob({ type, quality: 0.6 })
    return new Promise((done) => {
      const reader = new FileReader()
      reader.onload = () => done(typeof reader.result === 'string' ? reader.result : null)
      reader.onerror = () => done(null)
      reader.readAsDataURL(made)
    })
  }
  void Promise.all(['image/jpeg', 'image/png'].map((type) => primerPicture(type).catch(() => null))).then(
    ([shot, plain]) => {
      primerShot = shot ?? null
      primerPlain = plain ?? null
      priming = !shown && !tabOverview.open
    },
  )
  const primerWindows = $derived([
    { picture: primerShot, x: 40.3, y: 60.7, w: 1100, h: 700, scale: 0.27 },
    { picture: primerShot, x: 360.6, y: 60.7, w: 320, h: 320, scale: 1 },
    { picture: primerShot, x: 40.3, y: 300.4, w: 320, h: 200, scale: 2.1 },
    { picture: primerPlain, x: 760.2, y: 300.4, w: 320, h: 320, scale: 0.6 },
    { picture: null, x: 760.2, y: 60.7, w: 320, h: 200, scale: 1.3 },
  ])
  const primerWindow = (x: number, y: number, w: number, h: number, scale: number) =>
    drawn({ x, y, w: w * scale, h: h * scale, tab: 0, alpha: 1 }, w, h, cardCorner()).window
  function primed(node: HTMLElement) {
    const pane = workspace.panes.all.map((one) => marked('pane', one.id)).find((one) => one !== null)
    const box = pane?.getBoundingClientRect()
    if (pane && box && box.width > 0 && box.height > 0) {
      const copy = paneLookOf(pane)
      const head = pane.querySelector(':scope > .head')?.getBoundingClientRect().height ?? 0
      const pose = { x: 700.4, y: 380.6, w: box.width * 0.3, h: (box.height - head) * 0.3, tab: 0, alpha: 1 }
      const look = paneDrawn(pose, { x: 0, y: 0, zoom: 1 }, box, head, cardCorner(), 1, cornersOf(pane))
      Object.assign(copy.style, look, {
        position: 'fixed',
        left: `${box.x}px`,
        top: `${box.y}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
        transformOrigin: '0 0',
      })
      node.append(copy)
    }
    const pictures = [...node.querySelectorAll('img')].map((one) =>
      typeof one.decode === 'function' ? one.decode().catch(() => undefined) : Promise.resolve(),
    )
    const began = performance.now()
    let calm = 0
    let last = began
    const next = (now: number) => {
      calm = now - last < PRIMED.still ? calm + 1 : 0
      last = now
      if (calm < PRIMED.calm && now - began < PRIMED.most) requestAnimationFrame(next)
      else priming = false
    }
    void Promise.all(pictures).then(() => requestAnimationFrame(next))
  }
  $effect(() => {
    if (tabOverview.open) untrack(enter)
    else if (untrack(() => shown)) untrack(leave)
  })
  let layers = 0
  $effect(() => {
    if (!shown || !tabOverview.open) return
    const gone = overlays.show(close)
    layers = overlays.depth
    return gone
  })
  function holdKeys() {
    ;(elements.get(at ?? '')?.window ?? canvasNode)?.focus({ preventScroll: true })
  }
  function keysLost() {
    if (!shown || !tabOverview.open || overlays.depth > layers) return
    const at = document.activeElement
    if (at === null || at === document.body) holdKeys()
  }
  $effect(() => {
    if (windows.length || shown) queueMicrotask(keysLost)
  })
  function keptFromBehind(event: FocusEvent) {
    if (!shown || !tabOverview.open || overlays.depth > layers) return
    const to = event.target
    if (!(to instanceof Element) || !to.closest('[data-region]')) return
    if (to.closest('[data-notices], [role="dialog"], [role="alertdialog"]')) return
    holdKeys()
  }
  $effect(() => closeOnBack(shown && tabOverview.open, close))
  let arriving: string[] = []
  let arrivals = $state(0)
  $effect(() => {
    if (arrivals) untrack(flyIn)
  })
  function flyIn() {
    const come = arriving.filter((id) => elements.has(id) && !flights.has(id))
    arriving = []
    if (!come.length) return
    const entries = Object.fromEntries(untrack(() => windows).map((one) => [one.tab.id, one]))
    for (const id of come) {
      const entry = entries[id]
      if (!entry) continue
      const home = out ? homeOf(entry.tab, entry.slot) : null
      if (home) homes.set(id, home)
      flights.set(id, new Flight(home ?? lying(entry.slot)))
    }
    for (const id of come) paint(id)
    aimAll()
  }
  function placed(node: HTMLElement, id: string) {
    const face = node.querySelector<HTMLElement>(':scope > .face-box')
    const chip = node.querySelector<HTMLElement>(':scope > .chip')
    const ring = node.querySelector<HTMLElement>(':scope > .ring')
    if (!face || !chip || !ring) return
    elements.set(id, { window: node, face, chip, ring })
    arriving.push(id)
    arrivals++
    if (id === at) node.focus({ preventScroll: true })
    return {
      destroy() {
        elements.delete(id)
        flights.delete(id)
      },
    }
  }
  function named(node: HTMLElement, id: string) {
    captions.set(id, node)
    if (started) paint(id)
    return {
      destroy() {
        captions.delete(id)
      },
    }
  }
  function holdingTab(node: HTMLElement, copy: HTMLElement | undefined) {
    if (copy) node.replaceChildren(copy)
  }
  function closing(node: HTMLElement, id: string) {
    closers.set(id, node)
    if (started) paint(id)
    return {
      destroy() {
        closers.delete(id)
      },
    }
  }
  function shut(event: MouseEvent, tab: Tab) {
    event.stopPropagation()
    void workspace.closeAsking(tab.id)
  }
  $effect(() => relaid(laid))
  function relaid(now: Laid) {
    if (now.slots.length && untrack(() => shown)) untrack(aimAll)
  }
  function open(tab: Tab) {
    workspace.activate(tab.id)
    if (workspace.panes.at(tab.paneId)) close()
    else void cameForward(tab).then(close)
  }
  async function cameForward(tab: Tab) {
    for (let wait = 0; wait < 60 && !workspace.panes.at(tab.paneId); wait++) {
      await new Promise((go) => requestAnimationFrame(go))
    }
  }
  let pressed: { id: string; x: number; y: number; pointer: number } | null = null
  let dragged = false
  function down(event: PointerEvent, id: string) {
    if (event.button !== 0 || !out) return
    pressed = { id, x: event.clientX, y: event.clientY, pointer: event.pointerId }
    dragged = false
    event.stopPropagation()
  }
  function clicked(event: MouseEvent, tab: Tab) {
    if (dragged) {
      dragged = false
      return
    }
    if (event.ctrlKey || event.metaKey) {
      chosen = chosen.includes(tab.id) ? chosen.filter((one) => one !== tab.id) : [...chosen, tab.id]
      return
    }
    open(tab)
  }
  function carriedWith(id: string): string[] {
    const lying = (one: string) => flights.has(one) && resting.some((slot) => slot.id === one)
    if (chosen.includes(id)) return [id, ...chosen.filter((one) => one !== id)].filter(lying)
    chosen = []
    return [id]
  }
  function moved(event: PointerEvent) {
    if (pressed?.pointer !== event.pointerId) return
    const id = pressed.id
    if (!held) {
      if (!isDrag(event.clientX - pressed.x, event.clientY - pressed.y)) return
      const flight = flights.get(id)
      if (!flight) return
      const pose = flight.pose
      ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
      const grabbed = toCanvas(camera, pressed)
      const ids = carriedWith(id)
      const first = resting.find((one) => one.id === id)
      const tabs = ids.flatMap((one) => byId.get(one) ?? [])
      const from = cellOf.get(id) ?? spaceKey
      const together = ids.every((one) => cellOf.get(one) === from)
      held = {
        id,
        fx: (grabbed.x - pose.x) / Math.max(pose.w, 1),
        fy: (grabbed.y - pose.y) / Math.max(pose.h, 1),
        box: null,
        landing: null,
        from,
        goes:
          together && tabs.length && ids.every(onStrip)
            ? spacesFor(
                tabs.map((tab) => ({ ...movingOf(tab), at: workspace.spaceOfTab(tab) })),
                workspace,
                canWriteAt,
                mayCarry,
              ).map((one) => one.id)
            : [],
        with: ids.slice(1).flatMap((one) => {
          const slot = resting.find((lying) => lying.id === one)
          return slot && first ? [{ id: one, dx: slot.x - first.x, dy: slot.y - first.y, w: slot.w, h: slot.h }] : []
        }),
      }
      at = id
    }
    hand = toCanvas(camera, { x: event.clientX, y: event.clientY })
    const own = resting.find((one) => one.id === id)
    const w = own?.w ?? 1
    const h = own?.h ?? 1
    const box = { x: hand.x - held.fx * w, y: hand.y - held.fy * h, w, h }
    held = { ...held, box, landing: landingFor(hand) }
    for (const one of heldIds) follow(one)
    fly()
  }
  function landingFor(point: Point): (Landing & { kind: 'space' }) | null {
    if (!held) return null
    const from = held.from
    const goes = held.goes
    const now = held.landing?.key ?? from
    const cells = cellBoxes.filter((one) => one.key === from || goes.includes(one.key))
    const cell = all ? cellAt(cells, now, point.x, point.y, camera.zoom) : from
    return cell === from ? null : { kind: 'space', key: cell }
  }
  function pushedNow(): { key: string; boxes: Box[] } | null {
    if (!held) return null
    const boxes = [...heldIds].flatMap((id) => {
      const pose = flights.get(id)?.pose
      return pose ? [captioned({ x: pose.x, y: pose.y, w: pose.w, h: pose.h })] : []
    })
    return { key: held.landing?.key ?? held.from, boxes }
  }
  let hand: Point = { x: 0, y: 0 }
  function follow(id: string) {
    const box = heldBoxes.get(id)
    const flight = flights.get(id)
    if (!box || !flight) return
    flight.hold(box.x, box.y, box.w, box.h)
    paint(id)
    bubbles?.wake()
  }
  function up(event: PointerEvent) {
    if (pressed?.pointer !== event.pointerId) return
    pressed = null
    const hand = held
    if (!hand) return
    dragged = true
    const before = places.windows
    const lying = laid.slots
    const box = hand.box
    const ids = [hand.id, ...hand.with.map((one) => one.id)]
    held = null
    if (box) {
      places.keepWindows(Object.fromEntries(lying.map((one) => [one.id, one])), workspace.tabs)
    }
    if (hand.landing) void carry(ids, hand.landing, before)
    else if (box) {
      void settleApart(hand.from, false)
      const own = lying.filter((one) => cellOf.get(one.id) === spaceKey && onStrip(one.id))
      const strip = ids.every((one) => cellOf.get(one) === spaceKey && onStrip(one))
        ? stripLanding(own, hand.id, box)
        : null
      const order = own
        .filter((one) => ids.includes(one.id))
        .sort(readsBefore)
        .map((one) => one.id)
      if (strip) for (const id of order) drop([id], { kind: 'strip', paneId: strip.paneId, before: strip.before })
    }
    aimAll()
  }
  async function settleApart(key: string, itself: boolean) {
    await laidOut()
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read here and thrown away
    const outlines = new Map(
      cellBoxes.flatMap((one) => {
        const outline = outlineAt(one.key)
        return outline ? [[one.key, outline] as const] : []
      }),
    )
    const mine = outlines.get(key)
    if (!mine) return
    const movers = itself
      ? [key]
      : [...outlines].filter(([other, one]) => other !== key && meets(one, mine, CELLS_APART)).map(([other]) => other)
    for (const mover of movers) {
      const outline = outlines.get(mover)
      if (!outline) continue
      const others = [...outlines].filter(([other]) => other !== mover).map(([, one]) => one)
      if (!others.some((one) => meets(one, outline, CELLS_APART))) continue
      const box = boundsOf(outline)
      const middle = { x: box.x + box.w / 2, y: box.y + box.h / 2 }
      const spot = packed([{ key: mover, outline }], CELLS_APART, others, middle)[mover]
      if (!spot) continue
      shiftSpace(mover, spot.x, spot.y)
      outlines.set(mover, shifted(outline, spot.x, spot.y))
    }
  }
  function shiftSpace(key: string, dx: number, dy: number) {
    const own = resting.filter((one) => cellOf.get(one.id) === key)
    places.keepWindows(
      Object.fromEntries(own.map((one) => [one.id, { ...one, x: one.x + dx, y: one.y + dy }])),
      workspace.tabs,
    )
    const place = places.at(key)
    if (place) places.moved({ [key]: { ...place, x: place.x + dx, y: place.y + dy } })
  }
  function cancelled() {
    pressed = null
    held = null
    aside = {}
    aimAll()
  }
  async function carry(
    ids: readonly string[],
    landing: Landing & { kind: 'space' },
    before: Readonly<Record<string, Box>>,
  ) {
    for (const id of ids) {
      const box = before[id]
      if (box) places.keepWindows({ [id]: box }, workspace.tabs)
      else places.forgetWindow(id, workspace.tabs)
    }
    const went = await (await spaceMoving()).moveToSpace(ids, landing.key)
    if (went !== null) for (const id of ids) places.forgetWindow(id, workspace.tabs)
  }
  function drop(ids: readonly string[], landing: Landing & { kind: 'strip' }) {
    const id = ids[0]
    if (!id) return
    const strip = workspace.tabsIn(landing.paneId).map((tab) => tab.id)
    const into = stripPlace(strip, id, landing.before)
    if (into === null) return
    const fronts = workspace.panes.all.map((one) => [one.id, one.activeTabId] as const)
    const working = workspace.activeTabId
    workspace.moveTab(id, landing.paneId, into)
    const paneOf = (tab: string | null) => workspace.tabs.find((one) => one.id === tab)?.paneId
    for (const [pane, front] of fronts) if (front && paneOf(front) === pane) workspace.panes.activate(pane, front)
    if (working && paneOf(working)) workspace.activate(working)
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
    const next =
      windows[
        walk(
          windows.map((one) => one.slot),
          Math.max(from, 0),
          way,
        )
      ]
    if (!next) return
    event.preventDefault()
    at = next.tab.id
    unmoved = false
    camera = showing(camera, next.slot, screenRoom)
    elements.get(next.tab.id)?.window.focus({ preventScroll: true })
  }
  const spaces = $derived(workspace.shownSpaces)
  const zoomer = zoomGlide<Point>({
    scale: () => camera.zoom,
    zoom: (at, by) => (camera = zoomedAt(camera, at, by)),
    still: stillness,
  })
  function wheeled(node: HTMLElement) {
    const turn = (event: WheelEvent) => {
      event.preventDefault()
      const { deltaX, deltaY, deltaMode, ctrlKey, metaKey, clientX, clientY } = event
      const said = { deltaX, deltaY, deltaMode, ctrlKey, metaKey, x: clientX, y: clientY }
      handTakes()
      const from = zoomer.goal()
      const goal = aimed(from, said)
      zoomer.toward({ x: clientX, y: clientY }, goal.zoom / from, goal.ease)
    }
    node.addEventListener('wheel', turn, { passive: false })
    return {
      destroy() {
        node.removeEventListener('wheel', turn)
      },
    }
  }
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read by the handlers, never rendered
  const touching = new Map<number, Point>()
  let panning = false
  function grounded(event: PointerEvent) {
    if (!(event.target instanceof Element) || !event.target.closest('.floor')) return
    const space = out && event.button === 0 && !touching.size ? bubbleAt(event) : null
    handTakes()
    event.target.setPointerCapture(event.pointerId)
    if (space) {
      carrying = { key: space, pointer: event.pointerId, x: event.clientX, y: event.clientY, moving: false }
      return
    }
    touching.set(event.pointerId, { x: event.clientX, y: event.clientY })
    panning = touching.size > 1
  }
  function bubbleAt(point: { clientX: number; clientY: number }): string | null {
    if (!all) return null
    const at = toCanvas(camera, { x: point.clientX, y: point.clientY })
    for (const { key } of cellBoxes) {
      const outline = outlineAt(key)
      const by = offsetOf(key)
      if (outline && holds(by ? shifted(outline, by.x, by.y) : outline, at.x, at.y)) return key
    }
    return null
  }
  let over = $state<string | null>(null)
  function goInto(key: string) {
    if (key === spaceKey) close()
    else void workspace.showSpace(key).then(close)
  }
  let carrying = $state<{
    key: string
    pointer: number
    x: number
    y: number
    moving: boolean
  } | null>(null)
  function carried(event: PointerEvent) {
    const one = carrying
    if (one?.pointer !== event.pointerId) return
    const dx = event.clientX - one.x
    const dy = event.clientY - one.y
    if (!one.moving && !isDrag(dx, dy)) return
    one.moving = true
    const by = { x: dx / camera.zoom, y: dy / camera.zoom }
    const outline = outlineAt(one.key)
    if (!outline) return
    const others = cellBoxes.flatMap((cell) => {
      const shape = cell.key === one.key ? null : outlineAt(cell.key)
      return shape ? [{ key: cell.key, outline: shape }] : []
    })
    const pushed = pushedAside(shifted(outline, by.x, by.y), others, CELLS_APART, aside)
    aside = { ...pushed, [one.key]: by }
  }
  function setDown(event: PointerEvent) {
    const one = carrying
    if (one?.pointer !== event.pointerId) return
    carrying = null
    const moves = Object.entries(aside)
    aside = {}
    if (event.type !== 'pointerup') return
    if (!one.moving) return goInto(one.key)
    for (const [key, by] of moves) shiftSpace(key, by.x, by.y)
    void settleApart(one.key, true)
  }
  function dragging(event: PointerEvent) {
    if (carrying) return carried(event)
    const was = touching.get(event.pointerId)
    if (!was) {
      if (!pressed && !held) over = bubbleAt(event)
      return
    }
    const now = { x: event.clientX, y: event.clientY }
    const [first, second] = [...touching.entries()]
    if (touching.size === 2 && first && second) {
      const before: [Point, Point] = [first[1], second[1]]
      touching.set(event.pointerId, now)
      const after: [Point, Point] = [touching.get(first[0]) ?? first[1], touching.get(second[0]) ?? second[1]]
      camera = pinched(camera, before, after)
      return
    }
    if (!panning && !isDrag(now.x - was.x, now.y - was.y)) return
    panning = true
    camera = panned(camera, now.x - was.x, now.y - was.y)
    touching.set(event.pointerId, now)
  }
  function letGo(event: PointerEvent) {
    if (carrying) return setDown(event)
    if (!touching.delete(event.pointerId)) return
    if (!touching.size && !panning && event.type === 'pointerup') close()
    if (!touching.size) panning = false
  }
  const offstage = retried(() => import('./Offstage.svelte'))
</script>

<svelte:window
  onresize={() => {
    width = window.innerWidth
    height = window.innerHeight
  }}
  onfocusin={keptFromBehind}
  onfocusout={() => setTimeout(keysLost, 0)}
  onkeydown={(event: KeyboardEvent) => {
    if (shown && tabOverview.open && event.target === document.body) keyed(event)
  }}
/>

{#if priming && !shown}
  <div class="primer" aria-hidden="true" inert use:primed>
    {#each primerWindows as { picture, x, y, w, h, scale }, index (index)}
      {@const look = primerWindow(x, y, w, h, scale)}
      <span
        class="window"
        style:width="{w}px"
        style:height="{h}px"
        style:transform={look.transform}
        style:border-radius={look.borderRadius}
      >
        <span class="face-box primed-face">
          {#if picture}
            <img src={picture} alt="" draggable="false" />
            <img class="primed-plain" src={picture} alt="" draggable="false" />
            <Cross />
          {:else}
            <span>{'Words a window shows as the overview opens. '.repeat(12)}</span>
          {/if}
        </span>
        <span class="chip"><span class="chip-inner"><span class="chip-name">Overview</span></span></span>
        <span class="ring"></span>
      </span>
    {/each}
    {#each [primerShot, primerPlain] as picture, index (index)}
      {#if picture}
        <img
          class="primed-shrunk"
          src={picture}
          alt=""
          draggable="false"
          style:width="{1120 / devicePixelRatio}px"
          style:translate="{index * 40}px {index * 40}px"
        />
      {/if}
    {/each}
    <span class="closer primed-closer"><Cross /></span>
    <span class="caption primed-caption"><Cross /><span class="caption-name">Overview</span></span>
  </div>
{/if}

{#if shown}
  <div
    class="under"
    aria-hidden="true"
    bind:this={under}
    onselectstart={(event) => event.preventDefault()}
    ondragstart={(event) => event.preventDefault()}
  >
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
        {#each laid.seams as seam (seam.id)}
          <path d={seamPath(seam)} />
        {/each}
      </svg>
      {#each windows.slice(0, extras) as { slot, tab } (tab.id)}
        <span
          class="caption"
          style:translate="{slot.x}px {slot.y + slot.h + 8}px"
          style:width="calc({slot.w}px / var(--overview-names))"
          use:named={tab.id}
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
    use:wheeled
    onkeydown={keyed}
    onpointerdown={grounded}
    onpointermove={dragging}
    onpointerup={letGo}
    onpointercancel={letGo}
    onselectstart={(event) => event.preventDefault()}
    ondragstart={(event) => event.preventDefault()}
  >
    <div class="floor" class:is-over={over !== null} style:top="{barBottom}px" aria-hidden="true"></div>

    <div class="top" style:--overview-top="{barBottom > 0 ? barBottom : ROW}px" bind:this={top}>
      {#if spaces.length > 1}
        <button class="orden-chip scope" type="button" aria-pressed={all} onclick={() => void showAll(!all)}
          >{all ? 'Only this space' : 'All spaces'}</button
        >
      {/if}
      <button class="orden-button is-quiet tidy" type="button" onclick={() => void tidy()}>Tidy up</button>
    </div>

    <p class="blank" bind:this={blank} hidden={windows.length > 0 || cellsShown.length > 1 || (all && !sets)}>
      {all ? 'No tabs open' : 'No tabs in this space'}
    </p>

    {#each windows as { slot, tab }, index (tab.id)}
      {@const face = faceOf(slot, tab)}
      {@const live = asPanes[tab.id] && workspace.panes.at(tab.paneId)?.activeTabId === tab.id}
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
        onpointerdown={(event) => down(event, tab.id)}
        onpointermove={moved}
        onpointerup={up}
        onpointercancel={cancelled}
        use:placed={tab.id}
      >
        <span class="face-box" style:scale={slot.w / face.w}>
          {#if (!live || readsUp(tab)) && (index < extras || index < faced)}
            <WindowFace {tab} face={faces.of(tab.id)} width={face.w} height={face.h} flying={facesFly} live={!!live} />
          {/if}
        </span>
        <span class="chip" class:is-copy={!!tabsAsDrawn[tab.id]} aria-hidden="true">
          {#if tabsAsDrawn[tab.id]}
            <span class="chip-copy" use:holdingTab={tabsAsDrawn[tab.id]}></span>
          {:else}
            <span class="chip-inner"><TabMark {tab} /><span class="chip-name">{tab.shown}</span></span>
          {/if}
        </span>
        <span class="ring" style:--overview-line={1 / restZoom} aria-hidden="true"></span>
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
          onclick={(event) => shut(event, tab)}
          use:closing={tab.id}
        >
          <Cross />
        </button>
      {/if}
      {#if ridersDrawn[tab.id]}
        <span class="rider" class:is-front={tab.id === workspace.activeTabId} aria-hidden="true" use:riding={tab.id}
        ></span>
      {/if}
    {/each}
  </div>
  {#if out && !onTheWay}
    {#await quietly(offstage()) then Offstage}
      <Offstage.default
        tabs={windows.flatMap(({ tab }) => (asPanes[tab.id] ? [] : [tab]))}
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
  .canvas {
    --overview-caption: var(--text-base);
    --overview-cell-name: calc(var(--text-base) * 1.6);
    position: static;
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
  .primer {
    position: fixed;
    inset: 0;
    z-index: var(--z-float);
    overflow: hidden;
    opacity: 0.01;
    pointer-events: none;
  }
  .primed-face {
    width: 100%;
    height: 100%;
    padding: var(--space-4);
    overflow: hidden;
    background: var(--content-ground, var(--bg));
  }
  .primed-face img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border-radius: var(--card-radius);
    object-fit: cover;
    object-position: top;
  }
  .primed-shrunk {
    position: absolute;
    top: 0;
    left: 0;
  }
  .primed-face img.primed-plain {
    translate: 50% 50%;
    width: 50%;
    height: 50%;
    border-radius: 0;
  }
  .closer.primed-closer {
    opacity: 1;
    translate: 60px 60px;
  }
  .caption.primed-caption {
    --overview-names: 1;
    opacity: 1;
    translate: 120px 60px;
  }
  .under {
    --overview-caption: var(--text-base);
    --overview-cell-name: calc(var(--text-base) * 1.6);
    position: fixed;
    inset: 0;
    z-index: var(--z-raised);
    overflow: hidden;
    opacity: 0;
    pointer-events: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .world {
    position: absolute;
    top: 0;
    left: 0;
    width: 0;
    height: 0;
    transform-origin: 0 0;
  }
  .seams {
    position: absolute;
    top: 0;
    left: 0;
    overflow: visible;
    pointer-events: none;
  }
  .bubbles {
    position: absolute;
    top: 0;
    left: 0;
    transition: opacity var(--scope-ms) var(--ease-in-out);
  }
  .seams path {
    fill: none;
    stroke: color-mix(in srgb, var(--accent) 55%, var(--muted));
    stroke-width: calc(2.5px * var(--overview-line, 1));
    stroke-linecap: round;
    stroke-dasharray: none;
  }
  .window {
    position: fixed;
    top: 0;
    left: 0;
    padding: 0;
    border: 0;
    color: var(--text);
    font: inherit;
    text-align: start;
    overflow: hidden;
    transform-origin: 0 0;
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
  .face-box {
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: 0 0;
  }
  .chip.is-copy {
    background: none;
  }
  .chip-copy {
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
  }
  .chip {
    position: absolute;
    top: 0;
    left: 0;
    display: flex;
    align-items: center;
    transform-origin: 0 0;
    background: var(--tab-active, var(--surface));
    pointer-events: none;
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
    position: fixed;
    top: 0;
    left: 0;
    opacity: 0;
    transform-origin: 0 0;
    pointer-events: none;
  }
  .closer {
    --closer-size: 22px;
    position: fixed;
    top: 0;
    left: 0;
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
    transform-origin: 0 0;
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
    position: absolute;
    top: 0;
    left: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    color: var(--text);
    font-size: var(--overview-caption);
    white-space: nowrap;
    pointer-events: none;
    opacity: 0;
    transform-origin: 0 0;
    scale: var(--overview-names);
  }
</style>
