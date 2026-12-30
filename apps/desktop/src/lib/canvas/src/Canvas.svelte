<script lang="ts">
  import {
    carriedFiles,
    carriesFiles,
    dragged as draggedPaths,
    dropOver,
    frontTakes,
    hear,
    isTreeDrag,
    tabKeys,
    together,
    viewport,
    menu,
  } from '../../ui-kit/src/api'
  import { untrack } from 'svelte'
  import { on } from 'svelte/events'
  import { wordsBesidePicture } from '@orden/editor'
  import CanvasBar from './CanvasBar.svelte'
  import CanvasEdges from './CanvasEdges.svelte'
  import CanvasFind from './CanvasFind.svelte'
  import CanvasHands from './CanvasHands.svelte'
  import CanvasInk from './CanvasInk.svelte'
  import CanvasLasso from './CanvasLasso.svelte'
  import CanvasNode from './CanvasNode.svelte'
  import CanvasPicked from './CanvasPicked.svelte'
  import TextGrips from './TextGrips.svelte'
  import CanvasRubbing from './CanvasRubbing.svelte'
  import CanvasFar from './CanvasFar.svelte'
  import {
    type Camera,
    ctrlWheelZoom,
    graphPoint,
    heldGestures,
    pinching,
    settledTurn,
    snapped,
    turned,
    turnOf,
    unsnapped,
    wheelEase,
    zoomed,
  } from '../../camera/src/api'
  import { actualSize, canvasMenu, isPdfFile, put, run, writeText } from './actions'
  import {
    joined,
    movedBy,
    pickedBox,
    reattached,
    renewed,
    resizedPick,
    subset,
    inkColour,
    isPaper,
    isPicture,
    onPaper,
    steady,
    facingSide,
    SIDES,
    sidePoint,
    type Box,
    boxOf,
    edgeMiddle,
    handlesOf,
    isLineShape,
    leanOf,
    linesOf,
    loneText,
    nodeAt,
    overlaps,
    type Point,
    rectBetween,
    shapePath,
    type Asked,
    HANDLE,
    type Hit,
    hitAt,
    NOTHING,
    PORT,
    puts,
    roomFor,
  } from '../../plane/src/api'
  import { type Canvas as Plane, isShape, type Shape } from '@orden/markdown/canvas'
  import { clips, copyPicked, pasteText, typing } from './clip'
  import { cursorFor, type Over } from './cursor'
  import { atRest } from './each-frame'
  import { matches } from './find'
  import { hand } from './hand.svelte'
  import { aimed, fading, latticeLayers, latticeLevel, settled, stepped } from './lattice'
  import { modifierMark } from './card-links'
  import { middleDrag } from './middle-drag'
  import { drawnWidth, pens } from './pens.svelte'
  import { boxStyle } from './placed'
  import { Pointing } from './pointing.svelte'
  import { NO_SNAP, snapMove, snapPoint, snapResize } from './snap'
  import { CanvasStore } from './store.svelte'
  import { barOver, Stage, undoKeys } from './stage.svelte'
  import { tools } from './tools.svelte'
  import { workspace } from '../../workspace/src/api'
  import { dur, fade } from '../../platform/src/api'
  import { placeOf, trustsHtmlIn } from '../../sharing/src/api'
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
  let host = $state<HTMLElement>()
  let paper = $state<HTMLElement>()
  let width = $state(0)
  let height = $state(0)
  let hover = $state.raw<Hit>(NOTHING)
  let touchMultiTapAt = 0
  let placed = $state(false)
  let narrowed = $state(false)
  let finding = $state.raw<object | null>(null)
  let term = $state('')
  let looking = $state<string | null>(null)
  const camera = $derived(store.camera)
  let wheelFrom: Camera | null = null
  const STILL_AFTER = 180
  let moving = $state(false)
  let still = $state(true)
  let rastered = 0
  const looked = $derived(`${String(camera.x)} ${String(camera.y)} ${String(camera.scale)}`)
  $effect(() => {
    if (!looked) return
    const scale = camera.scale
    untrack(() => {
      if (!moving) rastered = scale
      moving = true
      still = false
    })
    return atRest(STILL_AFTER, () => {
      still = true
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
    finding = {}
  }
  function twist(x: number, y: number, by: number) {
    if (turn !== twistedTo) twisted = unsnapped(turn)
    twisted = settledTurn(twisted + by)
    store.camera = turned(camera, width, height, x, y, snapped(twisted) - turn)
    twistedTo = turnOf(store.camera)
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
    apply,
    menu: (point, buttons) => {
      const { x: clientX, y: clientY } = pointing.inWindow(point)
      showMenu(new MouseEvent('contextmenu', { clientX, clientY, buttons }), point)
    },
    drop: () => menu.hide(),
  })
  const stage = new Stage(pointing, measure)
  const palette = $derived(stage.palette)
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
    const snap = snapMove({ ...box, x: box.x + drag.dx, y: box.y + drag.dy }, others)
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
    const snap = snapResize(now, sizing.handle, bystanders(sizing.ids))
    return { dx: sizing.dx + snap.dx, dy: sizing.dy + snap.dy, guides: snap.guides }
  })
  const cardOf = (id: string | null | undefined) => shown.nodes.find((one) => one.id === id)
  const joining = $derived.by(() => {
    if (!pulling?.fromNode || !isLineShape(pulling.tool)) return null
    const node = cardOf(hitFor(pulling.to, false).node)
    if (!node || node.id === pulling.fromNode) return null
    const from = cardOf(pulling.fromNode)
    const side = facingSide(boxOf(node), { ...pulling.from, width: 0, height: 0 })
    const leaves = from ? sidePoint(boxOf(from), facingSide(boxOf(from), boxOf(node))) : pulling.from
    return { id: node.id, side, at: sidePoint(boxOf(node), side), leaves }
  })
  const pullSnap = $derived(pulling && !joining ? snapPoint(pulling.to, store.canvas.nodes.map(boxOf)) : NO_SNAP)
  const pullTo = $derived.by(() => {
    if (!pulling) return null
    return joining?.at ?? { x: pulling.to.x + pullSnap.dx, y: pulling.to.y + pullSnap.dy }
  })
  const rewiredTo = $derived.by(() => {
    if (!rewiring) return null
    const node = cardOf(hitFor(rewiring.to, false).node)
    if (!node) return { at: rewiring.to, onto: null }
    const edge = shown.edges.find((one) => one.id === rewiring.edge)
    const anchor = cardOf(rewiring.end === 'from' ? edge?.toNode : edge?.fromNode)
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
      return (base) => {
        const moved = movedBy(base, ids, dx, dy)
        return left ? joined(moved, left) : moved
      }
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
  function seenFrom(x: number, y: number, scale: number, margin: number): Box {
    const across = spanX / scale + 2 * margin
    const down = spanY / scale + 2 * margin
    return { x: x - across / 2, y: y - down / 2, width: across, height: down }
  }
  const roughly = (margin: number) => seenFrom(roughX * QUANTUM, roughY * QUANTUM, 2 ** (roughZoom / 4), margin)
  const inView = $derived(roughly(SLACK))
  const onPage = $derived(roughly(QUANTUM))
  const watched = $derived(seenFrom(camera.x, camera.y, camera.scale, 0))
  let playing = $state.raw<ReadonlySet<string>>(new Set())
  function heard(id: string, on: boolean) {
    if (playing.has(id) === on) return
    playing = new Set(on ? [...playing, id] : [...playing].filter((one) => one !== id))
  }
  const stays = ({ id }: { id: string }) => id === store.editing || playing.has(id)
  const cards = $derived(nodes.filter((node) => stays(node) || overlaps(boxOf(node), inView)))
  const far = $derived(cards.length > MOST_CARDS || (!placed && !store.framed && shown.nodes.length > MOST_CARDS))
  const wanted = $derived(far ? cards.filter(stays) : cards)
  let madeAround = $state.raw<ReadonlySet<string>>(new Set())
  const waiting = $derived(
    wanted.filter((node) => !stays(node) && !madeAround.has(node.id) && !overlaps(boxOf(node), onPage)),
  )
  const drawnCards = $derived.by(() => {
    if (waiting.length <= MADE_A_FRAME) return wanted
    const late = new Set(waiting)
    return wanted.filter((node) => !late.has(node))
  })
  $effect(() => {
    if (waiting.length <= MADE_A_FRAME) return
    const made = wanted.filter((node) => madeAround.has(node.id))
    const next = new Set([...made, ...waiting.slice(0, MADE_A_FRAME)].map((node) => node.id))
    const frame = requestAnimationFrame(() => (madeAround = next))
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
  const describes = $derived(
    `Canvas: ${store.canvas.nodes.length} cards, ${store.canvas.edges.length} links, ${store.canvas.ink.length} drawings`,
  )
  const lassoed = $derived(picked.size > 0 && store.pickedInk.length === picked.size)
  const porting = $derived(!gesture && store.editing === null && tools.which === 'select')
  const ported = $derived.by(() => {
    if (!porting) return null
    const node = cardOf(hover.port?.id ?? hover.node)
    return node && roomFor(boxOf(node), camera.scale, PORT) ? node.id : null
  })
  const portedBox = $derived(cardOf(ported))
  const drawing = $derived.by(() => {
    if (gesture?.kind !== 'connect') return null
    const from = cardOf(gesture.id)
    if (!from) return null
    return { from: sidePoint(boxOf(from), gesture.side), to: gesture.to, side: gesture.side }
  })
  const band = $derived(gesture?.kind === 'band' ? rectBetween(gesture.from, gesture.to) : null)
  const pullFrom = $derived(joining?.leaves ?? pulling?.from ?? null)
  const pullBox = $derived(pullFrom && pullTo ? rectBetween(pullFrom, pullTo) : null)
  function pulledPath(shape: Shape, from: Point, to: Point, box: Box): string {
    const up = (to.y - from.y) * (to.x - from.x) < 0
    const points = shapePath({ id: 'pulling', type: 'shape', shape, ...box, ...(up ? { up } : {}) })
    const d = `M ${points.map((one) => `${Math.round(one.x)} ${Math.round(one.y)}`).join(' L ')}`
    return isLineShape(shape) ? d : `${d} Z`
  }
  const HEAD = 11
  const pullHead = $derived.by(() => {
    if (pulling?.tool !== 'arrow' || !pullFrom || !pullTo) return null
    const dx = pullTo.x - pullFrom.x
    const dy = pullTo.y - pullFrom.y
    const away = Math.hypot(dx, dy)
    if (away < 1) return null
    return { ...pullTo, angle: (Math.atan2(dy, dx) * 180) / Math.PI, size: Math.min(HEAD, away / 3) }
  })
  const pickedLines = $derived(
    linesOf(
      shown.nodes,
      shown.edges.filter((edge) => store.isPicked(edge.id)),
    ),
  )
  const dotStyle = ({ x, y }: Point, size: number) => boxStyle({ x, y, width: size * unit, height: size * unit })
  const guides = $derived(
    dragSnap.guides.length ? dragSnap.guides : sizeSnap.guides.length ? sizeSnap.guides : pullSnap.guides,
  )
  const modulo = (value: number, by: number): number => (by > 0 ? ((value % by) + by) % by : 0)
  $effect(() => {
    if (!store.plane.follow()) return
    for (const view of store.plane.views) if (!view.framed && view.size) view.fit(view.size.width, view.size.height)
  })
  $effect(() => {
    const ink = tools.which === 'draw' || tools.which === 'erase' || tools.which === 'lasso'
    if (ink) untrack(() => (store.editing !== null ? (store.editing = null) : undefined))
  })
  const lockState = $derived(pageLock.state(tab.path))
  $effect(() => {
    store.plane.readOnly = !pageLock.editable(tab.note)
  })
  $effect(() => {
    if (focused && store.editing === null) frontTakes(host)
  })
  $effect(() => {
    const element = host
    if (!element) return
    const unheard = hear(element, { wheel: onWheel }, { passive: false })
    const unpinch = heldGestures(
      element,
      (at, by) => {
        const { x, y } = pointing.screenAt(at)
        store.camera = zoomed(camera, width, height, x, y, by)
      },
      (at, by) => {
        const { x, y } = pointing.screenAt(at)
        twist(x, y, by)
      },
    )
    return together(unheard, unpinch)
  })
  let shownAt: Camera | null = null
  function showFound(id: string) {
    store.frameOver([id], width, height)
    shownAt = store.camera
  }
  function pickFound(id: string) {
    looking = id
    store.pick(id)
    showFound(id)
  }
  function measure(element: HTMLElement) {
    if (!element.offsetWidth || !element.offsetHeight) return
    const was = height
    width = element.offsetWidth
    height = element.offsetHeight
    store.size = { width, height }
    if (placed && viewport.touch && was && height !== was) {
      if (looking !== null && camera === shownAt) showFound(looking)
      else store.pan(0, -(height - was) / 2)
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
    const look = () => (arrow ? hitFor(pointing.planeAt(arrow), arrow.coarse) : NOTHING)
    hover = still ? look() : untrack(look)
  })
  function apply(effect: Asked) {
    switch (effect.do) {
      case 'connect':
        run.connect(store, effect.from, effect.fromSide, effect.to, effect.toSide, effect.head)
        tools.done()
        break
      case 'reconnect':
        store.edit((canvas) => reattached(canvas, effect.edge, effect.end, effect.to))
        break
      case 'pull':
        void put(store, effect.tool, effect.from, effect.to)
        tools.done()
        break
      case 'place':
        if (effect.tool === 'words') writeText(store, effect.at, pointing.inWindow(effect.at))
        else void put(store, effect.tool, effect.at)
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
  $effect(() => holdFreeScroll())
  function onWheel(event: WheelEvent) {
    event.preventDefault()
    const held = event.ctrlKey || event.metaKey
    if (held && pinching()) return
    const notched = !held && freeScroll.notched(event)
    if (notched && !wheelFrom) wheelFrom = camera
    if (freeScroll.flipped && wheelFrom) store.look(wheelFrom)
    if (!notched) wheelFrom = null
    if (held || notched) {
      store.motion.zoom({ ...pointing.screenAt(event), width, height }, ctrlWheelZoom(event), wheelEase(event))
      return
    }
    const by = freeScroll.wheel(event)
    store.pan(-by.x, -by.y)
  }
  function onDoubleClick(event: MouseEvent) {
    if (touchMultiTapAt > 0 && event.timeStamp - touchMultiTapAt < 300) return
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
    const touch = pointerType === 'touch' || event.timeStamp - pointing.touchUpAt < 350
    if (!touch || store.editing !== null || event.detail !== 2) return
    touchMultiTapAt = event.timeStamp
    event.preventDefault()
    if (pointing.idleTaps < 2) return
    if (invites) void run.open(store, NOTHING, pointing.planeAt(event))
    else store.undo()
  }
  function showMenu(event: MouseEvent, point: Point, about = false) {
    const found = hitFor(point, viewport.touch)
    const thing = found.node ?? found.edge ?? found.stroke
    if (thing && !store.isPicked(thing)) store.pick(thing)
    const bare = !about && !thing && !found.ink && !found.handle
    const under = about ? null : nodeAt(shown.nodes, point, 12)
    const near = viewport.touch
    menu.show(
      { note: tab.note },
      event,
      canvasMenu(store, point, {
        bare,
        onBar: about,
        locked: under?.locked ? under.id : null,
        again: (rows, title) =>
          menu.show(
            { note: tab.note },
            new MouseEvent('contextmenu', { clientX: menu.at.left, clientY: menu.at.bottom }),
            rows,
            {
              title,
              near,
            },
          ),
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
    showMenu(event, pointing.planeAt(event))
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
    if (run.keys(store, event, { width, height, onfind: find })) {
      event.preventDefault()
      return
    }
    if (shortcuts.pressed('edit.select-all', event)) {
      event.preventDefault()
      store.pickAll([...store.canvas.nodes.map((node) => node.id), ...store.canvas.ink.map((stroke) => stroke.id)])
      return
    }
    undoKeys(store, event)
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
    if (!files.length || words) {
      pasteText(store, event, pasteSpot())
      return
    }
    event.preventDefault()
    void run.dropFiles(store, files, pasteSpot())
  }
  function onDrop(event: DragEvent) {
    const point = pointing.planeAt(event)
    const { dataTransfer } = event
    const paths = draggedPaths(dataTransfer)
    const dropped = filesIn(dataTransfer)
    const files = dropped.filter(isCanvasFile)
    const reading = paths.length || dropped.length ? null : carriedFiles.read(dataTransfer)
    if (paths.length) void run.dropPaths(store, paths, point)
    else if (reading) void reading.then((read) => run.dropFiles(store, read.filter(isCanvasFile), point))
    else if (files.length) void run.dropFiles(store, files, point)
    else return
    event.preventDefault()
  }
  function filesIn(transfer: DataTransfer | null): File[] {
    const listed = [...(transfer?.files ?? [])]
    return listed.length ? listed : [...(transfer?.items ?? [])].flatMap((item) => item.getAsFile() ?? [])
  }
  const isCanvasFile = (file: File): boolean =>
    file.type.startsWith('image/') || isPicture(file.name) || isPdfFile(file)
  const pickedColour = $derived.by(() => {
    const first = store.picked[0]
    if (!first) return null
    const node = store.canvas.nodes.find((one) => one.id === first)
    return node?.color ?? store.canvas.edges.find((one) => one.id === first)?.color ?? null
  })
  function colourPicked(colour: string | null, during: string) {
    run.colour(store, colour, during)
    if (colour !== null) tools.colour = colour
  }
  const pickedSpan = $derived.by(() => {
    if (box) return box
    const line = pickedLines[0]
    return line ? { ...edgeMiddle(line.ends), width: 0, height: 0 } : null
  })
  const overPicked = $derived.by(() => {
    const box = pickedSpan
    if (!box || gesture || (store.editing !== null && store.editing !== lone?.id) || !store.picked.length) return null
    return barOver(camera, { width, height }, store.asWritten(box), lone ? leanOf(lone) : undefined)
  })
  function overOf(found: Hit): Over {
    if (found.handle) return found.handle
    if (found.ink) return found.ink === 'inside' ? 'thing' : found.ink
    if (found.port || found.endpoint) return 'port'
    return found.node || found.edge || found.stroke ? 'thing' : null
  }
  const cursor = $derived.by(() => {
    if (viewport.touch) return undefined
    const { whole, size, stroke } = pens.eraser
    return cursorFor({
      tool: puts(tools.which) ? 'put' : tools.which,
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
  const onFrame = $derived(store.canvas.nodes.some((node) => node.type === 'group' && picked.has(node.id)))
  const empty = $derived(!store.canvas.nodes.length && !store.canvas.edges.length && !store.canvas.ink.length)
  const invites = $derived(empty && tools.which === 'select' && !store.readOnly)
  const papers = $derived.by(steady(() => store.canvas.nodes.filter(isPaper)))
</script>

<svelte:window onblur={letGoOfSpace} />

<div
  class="canvas orden-host"
  class:narrowed
  style:cursor
  data-gesture={gesture?.kind}
  data-entry={store.editing === null ? '' : undefined}
  data-links={tools.follows ? 'asked' : 'off'}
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
  {@attach (node) => on(node, 'click', onTapClick)}
  ondblclick={onDoubleClick}
  {@attach tabKeys(() => focused, onKeyDown, onKeyUp)}
  onfocusout={onFocusOut}
  oncopy={(event) => copyPicked(store, event)}
  oncut={(event) => copyPicked(store, event) && run.remove(store)}
  onpaste={onPaste}
  oncontextmenu={onContextMenu}
  use:middleDrag
  use:modifierMark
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
        scale={camera.scale}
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
          canvasPath={placeOf(tab.note)}
          trusted={trustsHtmlIn(tab.note)}
          root={workspace.rootAround(placeOf(tab.note))}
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
          onsight={stage.show}
          onleave={() => (store.editing = null)}
          onplaying={(on: boolean) => heard(node.id, on)}
        >
          {#if lone?.id === node.id && !gesture}<TextGrips {store} node={lone} {unit} {turn} />{/if}
        </CanvasNode>
      {/each}

      {#if portedBox}
        {@const ported = boxOf(portedBox)}
        {#each portedBox.id === lone?.id ? (['top', 'bottom'] as const) : SIDES as side (side)}
          <div
            class="port"
            class:near={hover.port?.id === portedBox.id && hover.port.side === side}
            style={dotStyle(sidePoint(ported, side), PORT)}
          ></div>
        {/each}
      {/if}

      {#if box && !lone}
        <div class="frame" style={boxStyle(box)} style:border-width="{unit}px"></div>

        {#each roomFor(box, camera.scale, HANDLE) ? handlesOf(box) : [] as { id, at } (id)}
          <div class="handle" style={dotStyle(at, HANDLE)}></div>
        {/each}

        {#if lassoed}
          {@const above = { x: box.x + box.width / 2, y: box.y - HANDLE * 3.4 * unit }}
          <div class="turn" style={dotStyle(above, HANDLE * 2)}></div>
        {/if}
      {/if}

      {#if band}
        <div class="band" style={boxStyle(band)}></div>
      {/if}

      {#if pulling && pullBox && pullTo && pullFrom}
        {#if !isShape(pulling.tool) || pulling.tool === 'rect' || pulling.tool === 'ellipse'}
          <div
            class="band pulling"
            class:round={pulling.tool === 'ellipse'}
            class:framed={pulling.tool === 'group'}
            style={boxStyle(pullBox)}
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
        <div class="port aiming" style={dotStyle(joining.at, PORT * 1.6)}></div>
      {/if}

      {#if rewiring && rewiredTo}
        <div class="port aiming" class:loose={rewiredTo.onto === null} style={dotStyle(rewiredTo.at, PORT * 1.6)}></div>
      {/if}

      {#each gesture ? [] : pickedLines as { edge, ends } (edge.id)}
        <div class="handle round" style={dotStyle(ends.from, HANDLE)}></div>
        <div class="handle round" style={dotStyle(ends.to, HANDLE)}></div>
      {/each}

      {#if pointing.eraser}
        <CanvasRubbing {...pointing.eraser} {unit} />
      {/if}

      {#each guides as guide, index (index)}
        {@const long = guide.to - guide.from}
        {@const line =
          guide.axis === 'x'
            ? { x: guide.at, y: guide.from, width: unit, height: long }
            : { x: guide.from, y: guide.at, width: long, height: unit }}
        <div class="guide" class:down={guide.axis === 'y'} style={boxStyle(line)}></div>
      {/each}

      {#if pointing.lasso.length > 1}
        <CanvasLasso points={pointing.lasso} {unit} />
      {/if}

      <CanvasHands
        hands={store.plane.hands}
        {unit}
        {palette}
        {camera}
        width={spanX}
        height={spanY}
        ongo={(at: { x: number; y: number }) => (store.camera = { ...camera, x: at.x, y: at.y })}
      />
    </div>

    <CanvasInk ink={shown.ink} live={pointing.live} {papers} {camera} width={spanX} height={spanY} {picked} {palette} />
  </div>

  {#if invites}
    <p class="hint" transition:fade={{ duration: dur(190) }}>
      {viewport.touch ? 'Double-tap to write' : 'Double-click to write'}
    </p>
  {/if}

  {#if !lockState && !viewport.softKeys}
    <CanvasBar {store} scale={camera.scale} onactual={() => actualSize(store, { width, height })} />
  {/if}

  {#if overPicked}
    <CanvasPicked
      {store}
      text={lone}
      {...overPicked}
      colour={pickedColour}
      grouping={onFrame ? 'ungroup' : store.picked.length > 1 ? 'group' : null}
      oncolour={colourPicked}
      ondelete={() => run.remove(store)}
      onmore={(event: MouseEvent) => {
        if (pickedSpan) showMenu(event, { x: pickedSpan.x + pickedSpan.width / 2, y: pickedSpan.y }, true)
      }}
    />
  {/if}

  {#if finding}
    <CanvasFind
      asked={finding}
      {term}
      hits={matches(store.canvas, term)}
      picked={looking}
      onroom={(room: number) => store.underFind(room)}
      onterm={(typed: string) => {
        term = typed
        looking = null
        const [id] = matches(store.canvas, typed)
        if (id !== undefined) pickFound(id)
      }}
      onpick={pickFound}
      onclose={() => {
        finding = null
        term = ''
        looking = null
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
