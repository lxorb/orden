<script lang="ts">
  import {
    carriedFiles,
    carriesFiles,
    dragged as draggedPaths,
    dropOver,
    isTreeDrag,
    tabKeys,
    viewport,
    menu,
  } from '../../ui-kit/src/api'
  import { untrack } from 'svelte'
  import { wordsBesidePicture } from '@orden/editor'
  import CanvasBar from './CanvasBar.svelte'
  import CanvasEdges from './CanvasEdges.svelte'
  import CanvasFind from './CanvasFind.svelte'
  import CanvasHands from './CanvasHands.svelte'
  import CanvasInk from './CanvasInk.svelte'
  import CanvasLasso from './CanvasLasso.svelte'
  import CanvasNode from './CanvasNode.svelte'
  import CanvasPicked from './CanvasPicked.svelte'
  import CanvasRubbing from './CanvasRubbing.svelte'
  import CanvasFar from './CanvasFar.svelte'
  import {
    type Camera,
    ctrlWheelZoom,
    graphPoint,
    heldGestures,
    intoSight,
    panned,
    pinching,
    screenPoint,
    settledTurn,
    snapped,
    turned,
    turnOf,
    unsnapped,
    wheelEase,
    zoomed,
  } from '../../camera/src/api'
  import { actualSize, canvasMenu, isPdfFile, LEAST_TEXT, place, pull, run, writeText } from './actions'
  import {
    coloured,
    joined,
    movedBy,
    pickedBox,
    renewed,
    resizedPick,
    subset,
    sized,
    type WordsChange,
    wordsChanged,
    wordsLook,
    withWidth,
    inkColour,
    readPalette,
    isPicture,
    inkOnPaper,
    isPaper,
    liveOnPaper,
    onPaper,
    paperInk,
    facingSide,
    SIDES,
    sidePoint,
    type Box,
    boxOf,
    edgeEnds,
    edgeMiddle,
    GRID,
    HANDLES,
    isLineShape,
    loneText,
    nodeAt,
    overlaps,
    type Point,
    rectBetween,
    shapePath,
  } from '../../plane/src/api'
  import { type Canvas as Plane, type Shape } from '@orden/markdown/canvas'
  import { clips, copyPicked, pasteText, typing } from './clip'
  import { cursorFor, type Over } from './cursor'
  import { atRest } from './each-frame'
  import { hand } from './hand.svelte'
  import { aimed, fading, latticeLayers, latticeLevel, settled, stepped } from './lattice'
  import { middleDrag } from './middle-drag'
  import { drawnWidth, pens, shownWidth } from './pens.svelte'
  import { hitAt, HANDLE, PORT, roomFor } from './hit'
  import { type Asked, type Hit, NOTHING, puts } from './pointer'
  import { Pointing } from './pointing.svelte'
  import { NO_SNAP, snapMove, snapPoint, snapResize } from './snap'
  import { CanvasStore } from './store.svelte'
  import { textHeight } from './text-height'
  import { tools } from './tools.svelte'
  import { followNote, workspace } from '../../workspace/src/api'
  import { dur, fade } from '../../platform/src/api'
  import { SideGrips } from '../../ui-controls/src/api'
  import { rooms } from '../../collab/src/api'
  import { trustsHtmlIn, sharedFromVault } from '../../sharing/src/api'
  import { pageLock } from '../../page-lock/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import type { Tab } from '../../documents/src/api'
  import { freeScroll, holdFreeScroll } from './free-scroll'

  const { tab, focused }: { tab: Tab; focused: boolean } = $props()
  const store = untrack(() => new CanvasStore(tab))
  const SLACK = 800
  const QUANTUM = 400
  const MOST_CARDS = 300
  const MADE_A_FRAME = 60
  const STILL: Point = { x: 0, y: 0 }
  const ROOM = 72
  const CARD_MARGIN = 24
  let host = $state<HTMLElement>()
  let paper = $state<HTMLElement>()
  let width = $state(0)
  let height = $state(0)
  let hover = $state.raw<Hit>(NOTHING)
  let touchMultiTapAt = 0
  let palette = $state.raw<Record<string, string>>({})
  let placed = $state(false)
  let narrowed = $state(false)
  let finding = $state(false)
  let askedFind = $state(0)
  const camera = $derived(store.camera)
  let wheelFrom: Camera | null = null
  const STILL_AFTER = 180
  let moving = $state(false)
  let rastered = 0
  const looked = $derived(`${String(camera.x)} ${String(camera.y)} ${String(camera.scale)}`)
  $effect(() => {
    if (!looked) return
    const scale = camera.scale
    untrack(() => {
      if (!moving) rastered = scale
      moving = true
    })
    return atRest(STILL_AFTER, () => {
      if (scale !== rastered) moving = false
    })
  })
  const unit = $derived(1 / camera.scale)
  const turn = $derived(turnOf(camera))
  const spanX = $derived(turn ? Math.ceil(Math.hypot(width, height)) : width)
  const spanY = $derived(turn ? spanX : height)
  const originX = $derived(spanX / 2 - camera.x * camera.scale)
  const originY = $derived(spanY / 2 - camera.y * camera.scale)
  let twisted = 0
  let twistedTo = 0
  function find() {
    finding = true
    askedFind++
  }
  function twist(x: number, y: number, by: number) {
    if (turn !== twistedTo) twisted = unsnapped(turn)
    twisted = settledTurn(twisted + by)
    store.camera = turned(camera, width, height, x, y, snapped(twisted) - turn)
    twistedTo = turnOf(store.camera)
  }
  const onScreen = (point: { x: number; y: number }) => screenPoint(camera, width, height, point)
  function screenBox(box: { x: number; y: number; width: number; height: number }) {
    const corners = [
      onScreen(box),
      onScreen({ x: box.x + box.width, y: box.y }),
      onScreen({ x: box.x, y: box.y + box.height }),
      onScreen({ x: box.x + box.width, y: box.y + box.height }),
    ]
    const xs = corners.map((one) => one.x)
    const ys = corners.map((one) => one.y)
    return {
      left: xs.reduce((low, one) => Math.min(low, one), Infinity),
      right: xs.reduce((high, one) => Math.max(high, one), -Infinity),
      top: ys.reduce((low, one) => Math.min(low, one), Infinity),
      bottom: ys.reduce((high, one) => Math.max(high, one), -Infinity),
    }
  }
  const THINNING = 210
  let crossing = untrack(() => settled(latticeLevel(camera.scale)))
  let stands = $state(crossing.at)
  let thinning = 0
  let thinnedAt = 0
  const patterns = $derived(latticeLayers(stands, camera.scale))
  $effect(() => {
    const want = latticeLevel(camera.scale, crossing.to)
    if (want === crossing.to) return
    crossing = aimed(crossing, want)
    if (!dur(THINNING)) {
      crossing = settled(want)
      stands = crossing.at
      return
    }
    const frame = (now: number) => {
      const dt = thinnedAt ? now - thinnedAt : 16
      thinnedAt = now
      crossing = stepped(crossing, dt, dur(THINNING))
      stands = crossing.at
      thinning = fading(crossing) ? requestAnimationFrame(frame) : 0
    }
    if (thinning) return
    thinnedAt = 0
    thinning = requestAnimationFrame(frame)
  })
  $effect(() => () => cancelAnimationFrame(thinning))
  const pointing: Pointing = new Pointing({
    store,
    host: () => host,
    paper: () => paper,
    size: () => ({ width, height }),
    sheet: () => null,
    inkBox: () => box,
    aspect: () => holdsShape,
    hit: (point, coarse) => hitFor(point, coarse),
    sketch: () => sketched,
    aim: () => pullTo,
    pan: (dx, dy) => (store.camera = panned(camera, dx, dy)),
    apply,
    menu: (point, buttons) => showMenu(point, false, buttons),
    drop: () => menu.hide(),
  })
  const gesture = $derived(pointing.gesture)
  const pulled = $derived(gesture && 'dx' in gesture && (gesture.dx || gesture.dy) ? gesture : null)
  const drag = $derived(pulled?.kind === 'drag' ? pulled : null)
  const sizing = $derived(pulled?.kind === 'resize' ? pulled : null)
  const pulling = $derived(gesture?.kind === 'pull' ? gesture : null)
  const rewiring = $derived(gesture?.kind === 'reconnect' ? gesture : null)
  function bystanders(ids: readonly string[]) {
    const moving = new Set(ids)
    return store.canvas.nodes.filter((node) => !moving.has(node.id)).map(boxOf)
  }
  const dragSnap = $derived.by(() => {
    if (!drag) return NO_SNAP
    const box = pickedBox(store.canvas, drag.ids)
    if (!box) return NO_SNAP
    const others = bystanders(drag.copies ? [] : drag.ids)
    const snap = snapMove({ ...box, x: box.x + drag.dx, y: box.y + drag.dy }, others, GRID / 2)
    return { dx: drag.dx + snap.dx, dy: drag.dy + snap.dy, guides: snap.guides }
  })
  const sizeSnap = $derived.by(() => {
    if (!sizing) return NO_SNAP
    const box = pickedBox(store.canvas, sizing.ids)
    if (!box) return NO_SNAP
    const now = {
      x: box.x + (sizing.handle.includes('w') ? sizing.dx : 0),
      y: box.y + (sizing.handle.includes('n') ? sizing.dy : 0),
      width: box.width + (sizing.handle.includes('e') ? sizing.dx : 0),
      height: box.height + (sizing.handle.includes('s') ? sizing.dy : 0),
    }
    if (sizing.aspect) return { dx: sizing.dx, dy: sizing.dy, guides: [] }
    const snap = snapResize(now, sizing.handle, bystanders(sizing.ids), GRID / 2)
    return { dx: sizing.dx + snap.dx, dy: sizing.dy + snap.dy, guides: snap.guides }
  })
  const JOINS = new Set(['line', 'arrow', 'elbow'])
  const joining = $derived.by(() => {
    if (!pulling?.fromNode || !JOINS.has(pulling.tool)) return null
    const found = hitFor(pulling.to, false)
    if (!found.node || found.node === pulling.fromNode) return null
    const node = shown.nodes.find((one) => one.id === found.node)
    if (!node) return null
    const from = shown.nodes.find((one) => one.id === pulling.fromNode)
    const side = facingSide(boxOf(node), { ...pulling.from, width: 0, height: 0 })
    const leaves = from ? sidePoint(boxOf(from), facingSide(boxOf(from), boxOf(node))) : pulling.from
    return { id: node.id, side, at: sidePoint(boxOf(node), side), leaves }
  })
  const pullSnap = $derived.by(() => {
    if (!pulling) return NO_SNAP
    if (joining) return NO_SNAP
    return snapPoint(pulling.to, store.canvas.nodes.map(boxOf), GRID / 2)
  })
  const pullTo = $derived.by(() => {
    if (!pulling) return null
    if (joining) return joining.at
    return { x: pulling.to.x + pullSnap.dx, y: pulling.to.y + pullSnap.dy }
  })
  const rewiredTo = $derived.by(() => {
    if (!rewiring) return null
    const found = hitFor(rewiring.to, false)
    const node = found.node ? shown.nodes.find((one) => one.id === found.node) : null
    if (!node) return { at: rewiring.to, onto: null }
    const other = shown.edges.find((one) => one.id === rewiring.edge)
    const far = other && (rewiring.end === 'from' ? other.toNode : other.fromNode)
    const anchor = shown.nodes.find((one) => one.id === far)
    const side = anchor ? facingSide(boxOf(node), boxOf(anchor)) : 'top'
    return { at: sidePoint(boxOf(node), side), onto: node.id }
  })
  const copying = $derived(drag?.copies ? drag.ids : null)
  const copies = $derived(copying && renewed(subset(store.canvas, copying)))
  const sketched = $derived.by((): ((base: Plane) => Plane) => {
    if (drag) {
      const { ids } = drag
      const { dx, dy } = dragSnap
      const left = copies
      return (base) => movedBy(left ? joined(base, left) : base, ids, dx, dy)
    }
    if (sizing) {
      const { ids, handle, aspect } = sizing
      const { dx, dy } = sizeSnap
      return (base) => resizedPick(base, ids, handle, dx, dy, aspect)
    }
    return pointing.sketch
  })
  const shown = $derived(sketched(store.canvas))
  const nodes = $derived(shown.nodes)
  const edges = $derived(shown.edges)
  const roughX = $derived(Math.round(camera.x / QUANTUM))
  const roughY = $derived(Math.round(camera.y / QUANTUM))
  const roughZoom = $derived(Math.round(Math.log2(camera.scale) * 4))
  const inView = $derived.by(() => {
    const scale = 2 ** (roughZoom / 4)
    const across = spanX / scale + 2 * SLACK
    const down = spanY / scale + 2 * SLACK
    return {
      x: roughX * QUANTUM - across / 2,
      y: roughY * QUANTUM - down / 2,
      width: across,
      height: down,
    }
  })
  let playing = $state.raw<ReadonlySet<string>>(new Set())
  function heard(id: string, on: boolean) {
    if (playing.has(id) === on) return
    playing = new Set(on ? [...playing, id] : [...playing].filter((one) => one !== id))
  }
  const cards = $derived(nodes.filter((node) => playing.has(node.id) || overlaps(boxOf(node), inView)))
  const watched = $derived.by(() => {
    const across = spanX / camera.scale / 2
    const down = spanY / camera.scale / 2
    return { x: camera.x - across, y: camera.y - down, width: across * 2, height: down * 2 }
  })
  const far = $derived(cards.length > MOST_CARDS || (!placed && !store.framed && shown.nodes.length > MOST_CARDS))
  const wanted = $derived(far ? cards.filter((node) => node.id === store.editing || playing.has(node.id)) : cards)
  const onPage = $derived.by(() => {
    const scale = 2 ** (roughZoom / 4)
    const across = spanX / scale + 2 * QUANTUM
    const down = spanY / scale + 2 * QUANTUM
    return {
      x: roughX * QUANTUM - across / 2,
      y: roughY * QUANTUM - down / 2,
      width: across,
      height: down,
    }
  })
  let madeAround = $state.raw<ReadonlySet<string>>(new Set())
  const drawnCards = $derived.by(() => {
    const waiting = wanted.filter((node) => !madeAround.has(node.id) && !overlaps(boxOf(node), onPage))
    if (waiting.length <= MADE_A_FRAME) return wanted
    const late = new Set(waiting.map((node) => node.id))
    return wanted.filter((node) => !late.has(node.id))
  })
  $effect(() => {
    const all = wanted
    const made = madeAround
    const waiting = all.filter((node) => !made.has(node.id) && !overlaps(boxOf(node), onPage))
    if (waiting.length <= MADE_A_FRAME) return
    const frame = requestAnimationFrame(() => {
      const still = new Set(all.map((node) => node.id))
      madeAround = new Set([
        ...[...made].filter((id) => still.has(id)),
        ...waiting.slice(0, MADE_A_FRAME).map((node) => node.id),
      ])
    })
    return () => cancelAnimationFrame(frame)
  })
  const drawnEdges = $derived.by(() => {
    if (far) return []
    const near = new Set(cards.map((node) => node.id))
    return edges.filter((edge) => near.has(edge.fromNode) || near.has(edge.toNode))
  })
  const picked = $derived(store.pickedSet)
  const holdsShape = $derived.by(() => {
    if (!store.picked.length) return false
    const cards = store.canvas.nodes.filter((node) => store.pickedSet.has(node.id))
    return cards.length === store.pickedSet.size && cards.every((node) => node.type === 'file' && isPicture(node.file))
  })
  const box = $derived(pickedBox(shown, store.picked))
  const lone = $derived(loneText(shown, store.picked))
  const inked = $derived(store.picked.length ? new Set(store.canvas.ink.map((stroke) => stroke.id)) : null)
  const describes = $derived(
    `Canvas: ${store.canvas.nodes.length} cards, ${store.canvas.edges.length} links, ${store.canvas.ink.length} drawings`,
  )
  const lassoed = $derived(!!inked && store.picked.every((id) => inked.has(id)))
  const porting = $derived(!gesture && store.editing === null && tools.which === 'select')
  const ported = $derived.by(() => {
    if (!porting) return null
    const under = hover.port?.id ?? hover.node
    const node = under === null ? undefined : shown.nodes.find((one) => one.id === under)
    if (!node || !roomFor(boxOf(node), camera.scale, PORT)) return null
    return node.id
  })
  const portedBox = $derived(shown.nodes.find((node) => node.id === ported) ?? null)
  const drawing = $derived.by(() => {
    if (gesture?.kind !== 'connect') return null
    const from = shown.nodes.find((node) => node.id === gesture.id)
    if (!from) return null
    return { from: sidePoint(boxOf(from), gesture.side), to: gesture.to, side: gesture.side }
  })
  const band = $derived(gesture?.kind === 'band' ? rectBetween(gesture.from, gesture.to) : null)
  const pullFrom = $derived(joining?.leaves ?? pulling?.from ?? null)
  const pullBox = $derived(pullFrom && pullTo ? rectBetween(pullFrom, pullTo) : null)
  const PLAIN = new Set(['text', 'words', 'file', 'picture', 'link', 'group', 'rect', 'ellipse'])
  function pulledPath(tool: string, from: Point, to: Point, box: Box): string {
    const line = isLineShape(tool as Shape)
    const points = shapePath({
      id: 'pulling',
      type: 'shape',
      shape: tool as Shape,
      ...box,
      ...(line && (to.y - from.y) * (to.x - from.x) < 0 ? { up: true } : {}),
    })
    const d = `M ${points.map((one) => `${Math.round(one.x)} ${Math.round(one.y)}`).join(' L ')}`
    return line ? d : `${d} Z`
  }
  const HEAD = 11
  const pullHead = $derived.by(() => {
    if (pulling?.tool !== 'arrow' || !pullFrom || !pullTo) return null
    const dx = pullTo.x - pullFrom.x
    const dy = pullTo.y - pullFrom.y
    const away = Math.hypot(dx, dy)
    if (away < 1) return null
    return {
      x: pullTo.x,
      y: pullTo.y,
      angle: (Math.atan2(dy, dx) * 180) / Math.PI,
      size: Math.min(HEAD, away / 3),
    }
  })
  const edgeHandles = $derived.by(() => {
    if (gesture) return []
    const out: { key: string; at: Point }[] = []
    const byId = new Map(shown.nodes.map((node) => [node.id, node]))
    for (const edge of shown.edges) {
      if (!store.isPicked(edge.id)) continue
      const from = byId.get(edge.fromNode)
      const to = byId.get(edge.toNode)
      if (!from || !to) continue
      const ends = edgeEnds(edge, boxOf(from), boxOf(to))
      out.push({ key: `${edge.id}:from`, at: ends.from }, { key: `${edge.id}:to`, at: ends.to })
    }
    return out
  })
  const guides = $derived(
    dragSnap.guides.length ? dragSnap.guides : sizeSnap.guides.length ? sizeSnap.guides : pullSnap.guides,
  )
  const modulo = (value: number, by: number): number => (by > 0 ? ((value % by) + by) % by : 0)
  const follows = (_value: unknown) => undefined
  $effect(() => {
    follows(tab.note.revision)
    if (store.follow() && !store.framed && width && height) store.fit(width, height)
  })
  $effect(() => {
    const id = store.editing
    const room = height - viewport.covered
    if (id === null || !viewport.touch || !viewport.typing || room <= 0) return
    untrack(() => {
      const node = store.canvas.nodes.find((one) => one.id === id)
      if (!node) return
      const { top, bottom } = screenBox(node)
      const by = intoSight(top, bottom, room, CARD_MARGIN)
      if (by) store.camera = panned(camera, 0, -by)
    })
  })
  $effect(() => {
    const ink = tools.which === 'draw' || tools.which === 'erase' || tools.which === 'lasso'
    if (ink) untrack(() => (store.editing !== null ? (store.editing = null) : undefined))
  })
  $effect(() => {
    const element = host
    if (!element) return
    const watcher = new ResizeObserver(() => measure(element))
    watcher.observe(element)
    measure(element)
    palette = readPalette(element)
    return () => watcher.disconnect()
  })
  $effect(() => {
    const element = host
    if (!element || typeof MutationObserver === 'undefined') return
    const watcher = new MutationObserver(() => (palette = readPalette(element)))
    watcher.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'style', 'data-theme'],
    })
    return () => watcher.disconnect()
  })
  const lockState = $derived(pageLock.state(tab.path))
  $effect(() => {
    store.readOnly = !pageLock.editable(tab.note)
  })
  $effect(() => {
    rooms.drawing(tab.note.key, store)
    return () => {
      store.gone()
      rooms.drawing(tab.note.key, null)
    }
  })
  $effect(() => {
    const shared = store.shared
    if (!shared) return
    shared.hand(pointing.at, pointing.live)
  })
  $effect(() => {
    const element = host
    if (!element) return
    store.heightOf = (node) => textHeight(element, node, { path: tab.path, trusted: trustsHtmlIn(tab.note) })
    return () => (store.heightOf = null)
  })
  $effect(() => {
    if (focused && store.editing === null && !finding) host?.focus({ preventScroll: true })
  })
  $effect(() => {
    const element = host
    if (!element) return
    element.addEventListener('wheel', onWheel, { passive: false })
    const unpinch = heldGestures(
      element,
      (at, by) => {
        const rect = element.getBoundingClientRect()
        store.camera = zoomed(camera, width, height, at.clientX - rect.left, at.clientY - rect.top, by)
      },
      (at, by) => {
        const rect = element.getBoundingClientRect()
        twist(at.clientX - rect.left, at.clientY - rect.top, by)
      },
    )
    return () => {
      element.removeEventListener('wheel', onWheel)
      unpinch()
    }
  })
  function measure(element: HTMLElement) {
    if (!element.offsetWidth || !element.offsetHeight) return
    const was = height
    width = element.offsetWidth
    height = element.offsetHeight
    if (placed && viewport.touch && was && height !== was) {
      store.camera = panned(camera, 0, -(height - was) / 2)
    }
    if (placed) return
    placed = true
    if (!store.framed) store.fit(width, height)
  }
  function pasteSpot(): Point {
    if (pointing.arrow) return pointing.planeAt(pointing.arrow)
    return graphPoint(camera, width, height, width / 2, height / 2)
  }
  const hitFor = (point: Point, coarse: boolean): Hit =>
    hitAt(
      {
        canvas: shown,
        picked: store.picked,
        box: lone ? null : box,
        scale: camera.scale,
        ported: untrack(() => ported),
        ports: porting,
        coarse,
        lassoed,
        near: (box: Box) => pointing.index.near(shown.ink, box),
      },
      point,
    )
  $effect(() => {
    if (gesture) return
    const { arrow } = pointing
    hover = arrow ? hitFor(pointing.planeAt(arrow), arrow.coarse) : NOTHING
  })
  const putting = () => ({ colour: tools.colour })
  function apply(effect: Asked) {
    switch (effect.do) {
      case 'connect':
        run.connect(store, effect.from, effect.fromSide, effect.to, effect.toSide, effect.head)
        tools.done()
        break
      case 'reconnect':
        run.reattach(store, effect.edge, effect.end, effect.to)
        break
      case 'pull':
        void pull(store, effect.tool, effect.from, effect.to, putting())
        tools.done()
        break
      case 'place':
        if (effect.tool === 'words') writeText(store, effect.at, pointing.inWindow(effect.at))
        else void place(store, effect.tool, effect.at, putting())
        tools.done()
        break
      case 'zoom':
        store.camera = zoomed(camera, width, height, effect.at.x, effect.at.y, effect.by)
        break
      case 'turn':
        twist(effect.at.x, effect.at.y, effect.by)
        break
      case 'follow':
      case 'page':
      case 'choose':
      case 'chosen':
        break
    }
  }
  function onWheel(event: WheelEvent) {
    const element = host
    if (!element) return
    event.preventDefault()
    pointing.halt()
    const rect = element.getBoundingClientRect()
    const held = event.ctrlKey || event.metaKey
    if (held && pinching()) return
    const notched = !held && freeScroll.notched(event)
    if (notched && !wheelFrom) wheelFrom = camera
    if (freeScroll.flipped && wheelFrom) {
      store.stillZoom()
      store.camera = wheelFrom
    }
    if (!notched) wheelFrom = null
    if (held || notched) {
      const at = { x: event.clientX - rect.left, y: event.clientY - rect.top, width, height }
      store.zoomToward(at, ctrlWheelZoom(event), wheelEase(event))
      return
    }
    const by = freeScroll.wheel(event)
    store.camera = panned(camera, -by.x, -by.y)
  }
  $effect(() => holdFreeScroll())
  function onDoubleClick(event: MouseEvent) {
    if (touchMultiTapAt > 0 && performance.now() - touchMultiTapAt < 300) return
    if (tools.which !== 'select') return
    const point = pointing.planeAt(event)
    const hit = hitFor(point, false)
    void run.open(store, hit, point)
    if (hit.node && store.editing === hit.node) store.caret = { id: hit.node, x: event.clientX, y: event.clientY }
  }
  function onTapClick(event: MouseEvent) {
    const target = event.target
    if (target instanceof Element && target.closest('.cluster, button, input, textarea, [contenteditable="true"]')) {
      return
    }
    const pointerType = 'pointerType' in event ? (event as PointerEvent).pointerType : ''
    const touch = pointerType === 'touch' || performance.now() - pointing.touchUpAt < 350
    if (!touch || store.editing !== null || event.detail !== 2) return
    touchMultiTapAt = performance.now()
    event.preventDefault()
    if (pointing.idleTaps < 2) return
    if (invites) void run.open(store, NOTHING, pointing.planeAt(event))
    else store.undo()
  }
  function showMenu(point: Point, about = false, buttons = 0) {
    const found = hitFor(point, viewport.touch)
    if (found.node && !store.isPicked(found.node)) store.pick(found.node)
    if (found.edge && !store.isPicked(found.edge)) store.pick(found.edge)
    if (found.stroke && !store.isPicked(found.stroke)) store.pick(found.stroke)
    const bare = !about && !found.node && !found.edge && !found.stroke && !found.ink && !found.handle
    const under = about ? null : nodeAt(shown.nodes, point, 12)
    const { x: clientX, y: clientY } = pointing.inWindow(point)
    const screen = { clientX, clientY }
    const near = viewport.touch
    menu.show(
      new MouseEvent('contextmenu', { ...screen, buttons }),
      canvasMenu(store, point, {
        bare,
        locked: under?.locked ? under.id : null,
        again: (rows, title) => menu.show(new MouseEvent('contextmenu', screen), rows, { title, near }),
        drawn: (id) => host?.querySelector<HTMLImageElement>(`[data-id="${CSS.escape(id)}"] > img.picture`) ?? null,
        path: tab.path,
        name: tab.name,
        palette,
        width,
        height,
        narrowed,
        trusted: trustsHtmlIn(tab.note),
        onnarrow: () => {
          narrowed = !narrowed
          if (narrowed) store.frame(width, height)
        },
        onfind: find,
      }),
      { title: 'Canvas', near },
    )
  }
  function onContextMenu(event: MouseEvent) {
    event.preventDefault()
    if (pointing.ownsMenu(event)) return
    if (pointing.lastPen || (hand.penSeen && viewport.touch)) return
    showMenu(pointing.planeAt(event), false, event.buttons)
  }
  function onKeyDown(event: KeyboardEvent) {
    if (typing(event.target)) return
    if (event.key === ' ' && store.editing === null) {
      event.preventDefault()
      pointing.send({ kind: 'space', down: true })
      return
    }
    if (event.key === 'Escape') {
      if (store.editing !== null) store.editing = null
      else if (narrowed) narrowed = false
      else if (tools.which !== 'select') tools.choose('select')
      else store.clearPicked()
      return
    }
    if (store.editing !== null) return
    if (
      run.keys(store, event, {
        width,
        height,
        path: tab.path,
        name: tab.name,
        palette,
        onfind: find,
      })
    ) {
      event.preventDefault()
      return
    }
    if (shortcuts.pressed('edit.select-all', event)) {
      event.preventDefault()
      store.pickAll([...store.canvas.nodes.map((node) => node.id), ...store.canvas.ink.map((stroke) => stroke.id)])
      return
    }
    if (shortcuts.pressed('edit.undo', event)) {
      event.preventDefault()
      store.undo()
      return
    }
    if (shortcuts.pressed('edit.redo', event) || shortcuts.pressed('edit.redo.alt', event)) {
      event.preventDefault()
      store.redo()
    }
  }
  function onKeyUp(event: KeyboardEvent) {
    if (event.key === ' ') letGoOfSpace()
    tools.released(event)
  }
  function letGoOfSpace() {
    if (pointing.machine.spacing) pointing.send({ kind: 'space', down: false })
  }
  function onFocusOut(event: FocusEvent) {
    const going = event.relatedTarget
    if (!(going instanceof Node && host?.contains(going))) letGoOfSpace()
  }
  function onPaste(event: ClipboardEvent) {
    if (!clips(store, event)) return
    const data = event.clipboardData
    const files = filesIn(data).filter(isCanvasFile)
    const words = wordsBesidePicture(data?.getData('text/html') ?? '', data?.getData('text/plain') ?? '')
    if (files.length && !words) {
      event.preventDefault()
      placeFiles(files, pasteSpot())
      return
    }
    pasteText(store, event, pasteSpot())
  }
  function onDrop(event: DragEvent) {
    const point = pointing.planeAt(event)
    const paths = draggedPaths(event.dataTransfer)
    if (paths.length) {
      event.preventDefault()
      void run.dropPaths(store, paths, point)
      return
    }
    const transfer = event.dataTransfer
    const dropped = filesIn(transfer)
    const reading = dropped.length ? null : carriedFiles.read(transfer ?? null)
    if (reading) {
      event.preventDefault()
      void reading.then((read) => placeFiles(read.filter(isCanvasFile), point))
      return
    }
    const files = dropped.filter(isCanvasFile)
    if (!files.length) return
    event.preventDefault()
    placeFiles(files, point)
  }
  function filesIn(transfer: DataTransfer | null | undefined): File[] {
    if (!transfer) return []
    const listed = [...transfer.files]
    if (listed.length) return listed
    return [...transfer.items]
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null)
  }
  function placeFiles(files: readonly File[], point: { x: number; y: number }) {
    void run.dropFiles(store, files, point)
  }
  function isCanvasFile(file: File): boolean {
    return file.type.startsWith('image/') || isPicture(file.name) || isPdfFile(file)
  }
  const pickedColour = $derived.by(() => {
    const first = store.picked[0]
    if (!first) return null
    const node = store.canvas.nodes.find((one) => one.id === first)
    return node?.color ?? store.canvas.edges.find((one) => one.id === first)?.color ?? null
  })
  function colourPicked(colour: string | null) {
    store.edit((canvas) => coloured(canvas, store.picked, colour))
    if (colour !== null) tools.colour = colour
  }
  const pickedSpan = $derived.by(() => {
    if (box) return box
    const edge = shown.edges.find((one) => store.isPicked(one.id))
    const from = edge && shown.nodes.find((one) => one.id === edge.fromNode)
    const to = edge && shown.nodes.find((one) => one.id === edge.toNode)
    if (!edge || !from || !to) return null
    const at = edgeMiddle(edgeEnds(edge, boxOf(from), boxOf(to)))
    return { x: at.x, y: at.y, width: 0, height: 0 }
  })
  const overPicked = $derived.by(() => {
    const box = pickedSpan
    if (!box || gesture || store.editing !== null || !store.picked.length) return null
    const seen = screenBox(box)
    const middle = (seen.left + seen.right) / 2
    const above = seen.top
    const under = seen.bottom
    const below = above < ROOM
    return {
      at: {
        x: Math.min(Math.max(middle, ROOM), Math.max(ROOM, width - ROOM)),
        y: below ? under : above,
      },
      below,
    }
  })
  function overOf(found: Hit): Over {
    if (found.handle) return found.handle
    if (found.ink === 'turn') return 'turn'
    if (found.ink === 'inside') return 'thing'
    if (found.ink) return found.ink
    if (found.port || found.endpoint) return 'port'
    if (found.node || found.edge || found.stroke) return 'thing'
    return null
  }
  const inHand = $derived.by(() => {
    const which = tools.which
    if (which === 'hand' || which === 'draw' || which === 'erase' || which === 'lasso') return which
    if (puts(which)) return 'put' as const
    return 'select' as const
  })
  const cursor = $derived.by(() => {
    if (viewport.touch) return undefined
    const { whole, size, stroke } = pens.eraser
    return cursorFor({
      tool: inHand,
      busy: gesture !== null,
      holding: pointing.machine.spacing,
      over: overOf(hover),
      nib: {
        size: drawnWidth(pens.current.size, camera.scale) * camera.scale,
        colour: inkColour(pens.current.colour, palette),
      },
      rub: { size: whole ? stroke : size, whole },
    })
  })
  const pickedWidth = $derived.by(() => {
    const stroke = store.canvas.ink.find((one) => store.isPicked(one.id))
    return stroke && shownWidth(stroke.size, camera.scale)
  })
  const pickedWords = $derived(wordsLook(store.canvas, store.picked))
  const onFrame = $derived(store.canvas.nodes.some((node) => node.type === 'group' && picked.has(node.id)))
  const empty = $derived(!store.canvas.nodes.length && !store.canvas.edges.length && !store.canvas.ink.length)
  const invites = $derived(empty && tools.which === 'select' && !store.readOnly)
  const papers = $derived(store.canvas.nodes.filter(isPaper))
  const inkOfPaper = $derived(paperInk(papers))
  const inkShown = $derived(inkOnPaper(shown.ink, papers, inkOfPaper))
  const liveShown = $derived(pointing.live && liveOnPaper(pointing.live, papers, inkOfPaper))
</script>

<svelte:window onblur={letGoOfSpace} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  class="canvas orden-host"
  class:narrowed
  style:cursor
  data-gesture={gesture?.kind}
  bind:this={host}
  role="application"
  aria-roledescription="Canvas"
  aria-label={describes}
  tabindex="-1"
  onpointerdown={pointing.down}
  onpointermove={pointing.move}
  onpointerup={pointing.up}
  onpointercancel={pointing.cancel}
  onpointerleave={(event) => pointing.gone(event.pointerType === 'mouse')}
  onclick={onTapClick}
  ondblclick={onDoubleClick}
  {@attach tabKeys(() => focused, onKeyDown, onKeyUp)}
  onfocusout={onFocusOut}
  oncopy={(event) => copyPicked(store, event)}
  oncut={(event) => copyPicked(store, event) && run.remove(store)}
  onpaste={onPaste}
  oncontextmenu={onContextMenu}
  use:middleDrag
  use:dropOver={(event) => {
    if (isTreeDrag(event.dataTransfer) || carriesFiles(event.dataTransfer)) {
      event.preventDefault()
    }
  }}
  ondrop={onDrop}
>
  <div
    class="turned"
    bind:this={paper}
    style:left={turn ? `${(width - spanX) / 2}px` : undefined}
    style:top={turn ? `${(height - spanY) / 2}px` : undefined}
    style:width={turn ? `${spanX}px` : undefined}
    style:height={turn ? `${spanY}px` : undefined}
    style:transform={turn ? `rotate(${turn}rad)` : undefined}
  >
    {#each patterns as level (level.every)}
      <div
        class="dots"
        style:--dot-step="{level.step}px"
        style:opacity={level.showing}
        style:left="{-level.step}px"
        style:top="{-level.step}px"
        style:width="{spanX + 2 * level.step}px"
        style:height="{spanY + 2 * level.step}px"
        style:transform="translate({modulo(originX - level.step / 2, level.step)}px, {modulo(
          originY - level.step / 2,
          level.step,
        )}px)"
      ></div>
    {/each}

    {#if far}
      <CanvasFar
        nodes={shown.nodes}
        edges={shown.edges}
        {picked}
        dimmed={narrowed}
        skip={store.editing}
        view={inView}
        {camera}
        {originX}
        {originY}
        width={spanX}
        height={spanY}
        {palette}
      />
    {/if}

    <div class="plane" class:moving style:transform="translate({originX}px, {originY}px) scale({camera.scale})">
      <CanvasEdges edges={drawnEdges} nodes={shown.nodes} picked={store.pickedSet} provisional={drawing} />

      {#each drawnCards as node (node.id)}
        <CanvasNode
          {node}
          canvasPath={tab.path}
          trusted={trustsHtmlIn(tab.note)}
          vault={sharedFromVault(tab.note)}
          root={workspace.rootHolding(tab.path)}
          picked={picked.has(node.id)}
          dimmed={narrowed && !picked.has(node.id)}
          paper={onPaper(node, papers)}
          editing={store.editing === node.id}
          caret={store.caret?.id === node.id ? store.caret : null}
          readOnly={store.readOnly}
          offset={STILL}
          scale={camera.scale}
          seen={watched}
          ontext={(text: string) => store.write(node.id, text)}
          onleave={() => (store.editing = null)}
          onfollow={followNote}
          onplaying={(on: boolean) => heard(node.id, on)}
        />
      {/each}

      {#if portedBox}
        {@const ported = boxOf(portedBox)}
        {#each SIDES as side (side)}
          {@const point = sidePoint(ported, side)}
          <div
            class="port"
            class:near={hover.port?.id === portedBox.id && hover.port.side === side}
            style:left="{point.x}px"
            style:top="{point.y}px"
            style:width="{PORT * unit}px"
            style:height="{PORT * unit}px"
          ></div>
        {/each}
      {/if}

      {#if lone && !gesture}
        <SideGrips
          box={lone}
          {unit}
          {turn}
          least={LEAST_TEXT}
          onwide={(wide: { x: number; width: number }, pull: string) =>
            store.edit((canvas) => withWidth(canvas, lone.id, wide), pull)}
        />
      {/if}

      {#if box && !lone}
        <div
          class="frame"
          style:left="{box.x}px"
          style:top="{box.y}px"
          style:width="{box.width}px"
          style:height="{box.height}px"
          style:border-width="{unit}px"
        ></div>

        {#each roomFor(box, camera.scale, HANDLE) ? HANDLES : [] as handle (handle.id)}
          <div
            class="handle"
            style:left="{box.x + ((handle.x + 1) / 2) * box.width}px"
            style:top="{box.y + ((handle.y + 1) / 2) * box.height}px"
            style:width="{HANDLE * unit}px"
            style:height="{HANDLE * unit}px"
          ></div>
        {/each}

        {#if lassoed}
          <div
            class="turn"
            style:left="{box.x + box.width / 2}px"
            style:top="{box.y - HANDLE * 3.4 * unit}px"
            style:width="{HANDLE * 2 * unit}px"
            style:height="{HANDLE * 2 * unit}px"
          ></div>
        {/if}
      {/if}

      {#if band}
        <div
          class="band"
          style:left="{band.x}px"
          style:top="{band.y}px"
          style:width="{band.width}px"
          style:height="{band.height}px"
        ></div>
      {/if}

      {#if pulling && pullBox && pullTo && pullFrom}
        {#if PLAIN.has(pulling.tool)}
          <div
            class="band pulling"
            class:round={pulling.tool === 'ellipse'}
            class:framed={pulling.tool === 'group'}
            style:left="{pullBox.x}px"
            style:top="{pullBox.y}px"
            style:width="{pullBox.width}px"
            style:height="{pullBox.height}px"
            style:border-width="{Math.max(1, unit)}px"
          ></div>
        {:else}
          <svg class="drawing" aria-hidden="true" width="1" height="1" style:overflow="visible">
            <path
              d={pulledPath(pulling.tool, pullFrom, pullTo, pullBox)}
              style:stroke-width="{2 * unit}px"
              style:stroke-dasharray="{6 * unit}
              {5 * unit}"
            />
            {#if pullHead}
              <path
                class="point"
                d="M 0 0 L {-pullHead.size} {-pullHead.size * 0.5} L {-pullHead.size} {pullHead.size * 0.5} Z"
                transform="translate({pullHead.x} {pullHead.y}) rotate({pullHead.angle})"
              />
            {/if}
          </svg>
        {/if}
      {/if}

      {#if joining}
        <div
          class="port aiming"
          style:left="{joining.at.x}px"
          style:top="{joining.at.y}px"
          style:width="{PORT * 1.6 * unit}px"
          style:height="{PORT * 1.6 * unit}px"
        ></div>
      {/if}

      {#if rewiring && rewiredTo}
        <div
          class="port aiming"
          class:loose={rewiredTo.onto === null}
          style:left="{rewiredTo.at.x}px"
          style:top="{rewiredTo.at.y}px"
          style:width="{PORT * 1.6 * unit}px"
          style:height="{PORT * 1.6 * unit}px"
        ></div>
      {/if}

      {#each edgeHandles as end (end.key)}
        <div
          class="handle round"
          style:left="{end.at.x}px"
          style:top="{end.at.y}px"
          style:width="{HANDLE * unit}px"
          style:height="{HANDLE * unit}px"
        ></div>
      {/each}

      {#if pointing.eraser}
        <CanvasRubbing {...pointing.eraser} {unit} />
      {/if}

      {#each guides as guide, index (index)}
        <div
          class="guide"
          class:down={guide.axis === 'y'}
          style:left="{guide.axis === 'x' ? guide.at : guide.from}px"
          style:top="{guide.axis === 'y' ? guide.at : guide.from}px"
          style:width="{guide.axis === 'x' ? unit : guide.to - guide.from}px"
          style:height="{guide.axis === 'y' ? unit : guide.to - guide.from}px"
        ></div>
      {/each}

      {#if pointing.lasso.length > 1}
        <CanvasLasso points={pointing.lasso} {unit} />
      {/if}

      <CanvasHands
        hands={store.hands}
        {unit}
        {palette}
        {camera}
        width={spanX}
        height={spanY}
        ongo={(at: { x: number; y: number }) => (store.camera = { ...camera, x: at.x, y: at.y })}
      />
    </div>

    <CanvasInk
      ink={inkShown}
      live={liveShown}
      ahead={pointing.ahead}
      {camera}
      width={spanX}
      height={spanY}
      {picked}
      {palette}
    />
  </div>

  {#if invites}
    <p class="hint" transition:fade={{ duration: dur(190) }}>
      {viewport.touch ? 'Double-tap to write' : 'Double-click to write'}
    </p>
  {/if}

  {#if !lockState && !(viewport.touch && viewport.typing)}
    <CanvasBar
      canundo={store.canUndo}
      canredo={store.canRedo}
      onundo={() => store.undo()}
      onredo={() => store.redo()}
      onerase={() => run.eraseAll(store)}
      scale={camera.scale}
      onactual={() => actualSize(store, { width, height })}
    />
  {/if}

  {#if overPicked}
    <CanvasPicked
      at={overPicked.at}
      below={overPicked.below}
      colour={pickedColour}
      size={pickedWidth}
      words={pickedWords}
      recent={pens.held.recent}
      grouping={onFrame ? 'ungroup' : store.picked.length > 1 ? 'group' : null}
      oncolour={colourPicked}
      onsize={(size: number, drag: string) =>
        store.edit((canvas) => sized(canvas, store.picked, drawnWidth(size, camera.scale)), drag)}
      onwords={(change: WordsChange) => store.edit((canvas) => wordsChanged(canvas, store.picked, change))}
      onduplicate={() => run.duplicate(store)}
      ondelete={() => run.remove(store)}
      ongroup={() => (onFrame ? run.ungroup(store) : run.group(store))}
      onmore={() => {
        if (pickedSpan) showMenu({ x: pickedSpan.x + pickedSpan.width / 2, y: pickedSpan.y }, true)
      }}
    />
  {/if}

  {#if finding}
    <CanvasFind
      canvas={store.canvas}
      asked={askedFind}
      onpick={(id: string) => {
        store.pick(id)
        store.frameOver([id], width, height)
      }}
      onclose={() => {
        finding = false
        host?.focus({ preventScroll: true })
      }}
    />
  {/if}
</div>

<style>
  .canvas {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow: clip;
    background: var(--page-ground, var(--bg));
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    -webkit-tap-highlight-color: transparent;
    cursor: default;
  }
  .turned {
    position: absolute;
    inset: 0;
    transform-origin: center;
  }
  .dots {
    position: absolute;
    pointer-events: none;
    background-image: radial-gradient(circle at center, var(--canvas-dot) 1px, transparent 1.2px);
    background-size: var(--dot-step) var(--dot-step);
    will-change: transform;
  }
  .plane {
    position: absolute;
    left: 0;
    top: 0;
    width: 0;
    height: 0;
    transform-origin: 0 0;
  }
  .plane.moving {
    will-change: transform;
  }
  .port,
  .handle,
  .turn {
    position: absolute;
    box-sizing: border-box;
    translate: -50% -50%;
    z-index: var(--z-grip);
  }
  .port {
    border-radius: 50%;
    background: var(--surface);
    border: 1.5px solid var(--accent);
    opacity: 0.75;
    transition:
      opacity var(--dur-fast) var(--ease-out),
      scale var(--dur-fast) var(--ease-out);
  }
  .port.near {
    opacity: 1;
  }
  .port.near {
    scale: 1.5;
  }
  .port.aiming {
    background: var(--accent);
    opacity: 1;
    z-index: var(--z-tools);
  }
  .port.aiming.loose {
    background: var(--surface);
    border-style: dashed;
  }
  .handle {
    border-radius: 2px;
    background: var(--surface);
    border: 1.5px solid var(--accent);
  }
  .handle.round {
    border-radius: 50%;
  }
  .turn {
    border-radius: 50%;
    background: var(--surface);
    border: 1.5px solid var(--accent);
  }
  .frame {
    position: absolute;
    box-sizing: border-box;
    border: 1px solid var(--accent);
    box-shadow: 0 0 0 1px var(--surface);
    border-radius: 3px;
    pointer-events: none;
    z-index: var(--z-grip);
  }
  .band {
    position: absolute;
    background: var(--accent-soft);
    border: 1px solid var(--accent);
    box-shadow: 0 0 0 1px var(--surface);
    border-radius: 2px;
    pointer-events: none;
    z-index: var(--z-grip);
  }
  .band.pulling {
    background: none;
    border-style: dashed;
  }
  .band.pulling.round {
    border-radius: 50%;
  }
  .band.pulling.framed {
    border-radius: var(--radius-lg);
  }
  .drawing {
    position: absolute;
    left: 0;
    top: 0;
    pointer-events: none;
    z-index: var(--z-grip);
  }
  .drawing path {
    fill: none;
    stroke: var(--accent);
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .drawing path.point {
    fill: var(--accent);
    stroke: none;
    stroke-dasharray: none;
  }
  .guide {
    position: absolute;
    background: var(--accent);
    opacity: 0.7;
    pointer-events: none;
    z-index: var(--z-grip);
  }
  .hint {
    position: absolute;
    left: 50%;
    top: 50%;
    margin: 0;
    translate: -50% -50%;
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-base);
    text-align: center;
    pointer-events: none;
    user-select: none;
    -webkit-user-select: none;
  }
  :global([data-touch]) .hint {
    font-size: var(--touch-text);
  }
</style>
