<script lang="ts">
  import Copy from 'lucide/dist/esm/icons/copy.mjs'
  import CopyPlus from 'lucide/dist/esm/icons/copy-plus.mjs'
  import Download from 'lucide/dist/esm/icons/download.mjs'
  import FilePlus from 'lucide/dist/esm/icons/file-plus.mjs'
  import MoveHorizontal from 'lucide/dist/esm/icons/move-horizontal.mjs'
  import Printer from 'lucide/dist/esm/icons/printer.mjs'
  import Scan from 'lucide/dist/esm/icons/scan.mjs'
  import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
  import ZoomIn from 'lucide/dist/esm/icons/zoom-in.mjs'
  import type { IconNode } from 'lucide'
  import {
    longPress,
    said,
    surfaceScrollbar,
    tabKeys,
    viewport,
    DIVIDER,
    menu,
    type MenuEntry,
    withoutPalms,
  } from '../../ui-kit/src/api'
  import { untrack } from 'svelte'
  import {
    type BarRoom,
    CanvasBar,
    CanvasFind,
    CanvasHands,
    CanvasInk,
    CanvasLasso,
    CanvasNode,
    CanvasPicked,
    CanvasRubbing,
    clips,
    copyPicked,
    drawnWidth,
    type Found,
    freeScroll,
    grasp,
    hand,
    holdFreeScroll,
    InkIndex,
    inks,
    kindOf,
    LEAST_TEXT,
    matches,
    middleDrag,
    nudged,
    pasteText,
    pens,
    putWords,
    RightPan,
    Rubbing,
    rubReach,
    run,
    shownWidth,
    takesOver,
    tapped,
    textHeight,
    type Tool,
    toolPressed,
    tools,
    typing,
    writeText,
  } from '../../canvas/src/api'
  import PagesPage from './PagesPage.svelte'
  import PagesTemplate from './PagesTemplate.svelte'
  import { PATTERN_ICONS } from './templates'
  import PagesSlot from './PagesSlot.svelte'
  import PagesZoom from './PagesZoom.svelte'
  import {
    type Camera,
    Coast,
    ctrlWheelZoom,
    graphPoint,
    heldGestures,
    intoSight,
    NOTCH,
    pinching,
    turnOf,
    wheelEase,
  } from '../../camera/src/api'
  import {
    cardsInLasso,
    Contacts,
    DEFAULT_INK,
    type Drawn,
    drawnFrom,
    drawnOn,
    drawnTo,
    hovering,
    leadPoint,
    movedBy,
    penFelt,
    pickedBox,
    type Point,
    readPalette,
    rectBetween,
    inkOnPaper,
    isPaper,
    liveOnPaper,
    loneText,
    onPaper,
    paperInk,
    rubbedBetween,
    samplesOf,
    sized,
    type WordsChange,
    wordsChanged,
    wordsLook,
    strokesInLasso,
    Stylus,
    tidied,
    withStroke,
    withWidth,
  } from '../../plane/src/api'
  import { freshId, type InkPoint, type InkStroke, type Pattern, type Spacing } from '@orden/markdown/canvas'
  import { copyText, SideGrips, tick } from '../../ui-controls/src/api'
  import { pageAt, reshaped } from '@orden/markdown/pages'
  import { forReader, samePath } from '../../platform/src/api'
  import {
    type Highlight,
    loadHighlights,
    marksFromOutside,
    outlineOf,
    paperAhead,
    paperEdition,
    paperPathOf,
    sameOutline,
    PapersHeld,
    placesOnPaper,
    textsOf,
  } from '../../pdf/src/api'
  import { caretAt, type Chosen, chooseTo, chosenIn, wordAround } from './choose'
  import { inSight } from './sight'
  import { PagesStore } from './store.svelte'
  import { rooms } from '../../collab/src/api'
  import { sharedFromVault, trustsHtmlIn } from '../../sharing/src/api'
  import { pageLock } from '../../page-lock/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { pages as pagesState } from './showing.svelte'
  import type { Tab } from '../../documents/src/api'
  import { followHref, workspace } from '../../workspace/src/api'
  import { pans } from './starts'

  const { tab, focused }: { tab: Tab; focused: boolean } = $props()
  const store = untrack(() => new PagesStore(tab))
  untrack(() => {
    const file = store.pages.find((one) => one.file)?.file
    const note = tab.note.path
    if (file) paperAhead({ file, note, root: workspace.rootHolding(note), shared: tab.note.shared })
  })
  const A_TWITCH = 6
  const A_MARGIN = 24
  const INKING: ReadonlySet<Tool> = new Set<Tool>(['draw', 'erase', 'lasso'])
  const PAPER_TOOLS: ReadonlySet<Tool> = new Set<Tool>(['select', 'hand', 'draw', 'erase', 'lasso', 'words'])
  const GRACE = 160
  const follows = (_value: unknown) => undefined
  let host = $state<HTMLElement>()
  let paper = $state<HTMLElement>()
  let width = $state(0)
  let height = $state(0)
  let palette = $state<Record<string, string>>({})
  const pages = $derived(store.pages)
  const canvas = $derived(store.canvas)
  const camera = $derived(store.camera)
  const showing = $derived(store.showing)
  const turned = $derived(store.pages[showing - 1] ?? null)
  const templated = $derived(turned && !turned.file && !store.readOnly ? turned : null)
  const unit = $derived(1 / camera.scale)
  const writable = $derived(!store.readOnly)
  const trusted = $derived(trustsHtmlIn(tab.note))
  const cards = $derived(canvas.nodes.filter((node) => node.type !== 'page'))
  const slot = $derived(store.slot)
  const sight = $derived(inSight(pages, camera, turnOf(camera) ? Math.hypot(width, height) : height))
  const near = $derived(pages.slice(sight.from, sight.to))
  const sheetsOfPaper = $derived(pages.filter(isPaper))
  const inkOfPaper = $derived(paperInk(sheetsOfPaper))
  const STILL = 250
  let still = $state(true)
  $effect(() => {
    const at = camera
    still = false
    const timer = setTimeout(() => {
      if (at === camera) still = true
    }, STILL)
    return () => clearTimeout(timer)
  })
  const seen = $derived.by(() => {
    const turned = turnOf(camera) ? Math.hypot(width, height) : 0
    const across = (turned || width) / camera.scale / 2
    const down = (turned || height) / camera.scale / 2
    return { x: camera.x - across, y: camera.y - down, width: across * 2, height: down * 2 }
  })
  $effect(() => {
    store.measured(width, height)
  })
  $effect(() => {
    const id = store.editing
    const room = height - viewport.covered
    if (id === null || !viewport.touch || !viewport.typing || room <= 0) return
    untrack(() => {
      const node = canvas.nodes.find((one) => one.id === id)
      if (!node) return
      const top = height / 2 + (node.y - camera.y) * camera.scale
      const by = intoSight(top, top + node.height * camera.scale, room, A_MARGIN)
      if (by) store.camera = store.held({ ...camera, y: camera.y + by / camera.scale })
    })
  })
  $effect(() => {
    const asked = workspace.gotoPage
    const first = tab.page
    if (!height || !pages.length || (first === undefined && !asked)) return
    untrack(() => {
      if (first !== undefined) {
        tab.page = undefined
        store.turnToPaper(first)
      }
      if (asked && tab.path && samePath(asked.path, tab.path)) {
        workspace.gotoPage = null
        store.turnToPaper(asked.page)
      }
    })
  })
  $effect(() => {
    const id = tab.id
    pagesState.arrived(id, store)
    return () => pagesState.gone(id, store)
  })
  $effect(() => {
    if (store.framed || !width || !height || !store.widest) return
    store.open(false)
  })
  $effect(() => {
    if (focused && !PAPER_TOOLS.has(tools.which)) tools.choose('select')
  })
  $effect(() => {
    follows(tab.note.revision)
    store.follow()
  })
  $effect(() => {
    const element = host
    if (!element) return
    const watcher = new ResizeObserver(() => {
      width = element.clientWidth
      height = element.clientHeight
    })
    watcher.observe(element)
    width = element.clientWidth
    height = element.clientHeight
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
  const lockState = $derived(tab.kind === 'pdf' ? null : pageLock.state(tab.path))
  $effect(() => {
    store.readOnly = !pageLock.editable(tab.note) || tab.kind === 'pdf'
  })
  $effect(() => {
    rooms.drawing(tab.note.key, store)
    return () => {
      store.gone()
      rooms.drawing(tab.note.key, null)
    }
  })
  $effect(() => {
    store.shared?.hand(pointing, live)
  })
  const backing = $derived(pages.find((one) => one.file)?.file ?? null)
  interface PaperHit {
    paper: number
    at: number
    length: number
  }
  const MOST_HITS = 500
  let finding = $state(false)
  let marking = $state(true)
  let askedFind = $state(0)
  let term = $state('')
  let texts = $state.raw<readonly string[]>([])
  let looking = $state.raw<PaperHit | null>(null)
  let centring = false
  $effect(() => {
    const file = backing
    const note = tab.note.path
    if (!finding || !file) return
    const at = { file, note, root: workspace.rootHolding(note), shared: tab.note.shared }
    paperEdition(at)
    let mine = true
    void textsOf(at).then((read) => {
      if (mine) texts = read
    })
    return () => {
      mine = false
    }
  })
  const paperHits = $derived.by((): PaperHit[] => {
    const wanted = term.trim()
    if (!finding || !wanted) return []
    const out: PaperHit[] = []
    for (const page of pages) {
      if (page.file !== backing || !page.page) continue
      for (const { at, length } of placesOnPaper(texts[page.page - 1] ?? '', wanted)) {
        out.push({ paper: page.page, at, length })
        if (out.length >= MOST_HITS) return out
      }
    }
    return out
  })
  const soughtOn = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away inside the derived
    const on = new Map<number, PaperHit[]>()
    const shown = shownHit
    const marked = marking
      ? paperHits
      : paperHits.filter((hit) => hit.paper === shown?.paper && hit.at === shown.at && hit.length === shown.length)
    for (const hit of marked) {
      const held = on.get(hit.paper)
      if (held) held.push(hit)
      else on.set(hit.paper, [hit])
    }
    return on
  })
  const shownHit = $derived.by(() => {
    const was = looking
    if (!was) return null
    const kept = paperHits.some((hit) => hit.paper === was.paper && hit.at === was.at && hit.length === was.length)
    return kept ? was : null
  })
  const hitId = (hit: PaperHit): string => `paper:${hit.paper}:${hit.at}`
  const found = $derived<Found[]>(
    finding
      ? [
          ...paperHits.map((hit) => ({ id: hitId(hit) })),
          ...matches(canvas, term).filter((one) => cards.some((card) => card.id === one.id)),
        ]
      : [],
  )
  function pickFound(id: string) {
    const hit = paperHits.find((one) => hitId(one) === id)
    if (hit) {
      looking = hit
      centring = true
      store.turnToPaper(hit.paper)
      return
    }
    const node = canvas.nodes.find((one) => one.id === id)
    if (!node) return
    looking = null
    store.pick(id)
    store.camera = store.held({
      ...camera,
      x: node.x + node.width / 2,
      y: node.y + node.height / 2,
    })
  }
  function foundAt(box: { x: number; y: number; width: number; height: number }) {
    if (!centring) return
    centring = false
    store.camera = store.held({
      ...camera,
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
    })
  }
  function seek(said: string) {
    if (said === term) return
    term = said
    looking = null
  }
  function stopFinding() {
    finding = false
    term = ''
    looking = null
    host?.focus({ preventScroll: true })
  }
  $effect(() => {
    const file = backing
    const note = tab.note.path
    const shared = tab.note.shared
    if (!file) return
    let mine = true
    const at = { file, note, root: untrack(() => workspace.rootHolding(note)), shared }
    paperEdition(at)
    void outlineOf(at).then((rows) => {
      if (!mine) return
      if (!sameOutline(store.outline, rows)) store.outline = rows
      store.outlineOf = file
    })
    void paperPathOf(at).then((path) => {
      if (mine) paperPath = path
    })
    return () => {
      mine = false
    }
  })
  let paperPath = $state<string | null>(null)
  $effect(() => {
    const path = paperPath
    if (!path) return
    follows(marksFromOutside(path))
    let mine = true
    void loadHighlights(forReader(path)).then((sheet) => {
      if (mine) store.marks = sheet.highlights
    })
    return () => {
      mine = false
      if (paperPath !== path) store.marks = []
    }
  })
  const NO_MARKS: readonly Highlight[] = []
  const NO_HITS: readonly PaperHit[] = []
  const marksOn = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and thrown away inside the derived
    const out = new Map<number, Highlight[]>()
    for (const mark of store.marks) {
      const held = out.get(mark.page)
      if (held) held.push(mark)
      else out.set(mark.page, [mark])
    }
    return out
  })
  const papers = new PapersHeld()
  $effect(() => {
    const note = tab.note.path
    const root = workspace.rootHolding(note)
    const shared = tab.note.shared
    const files = new Set(pages.flatMap((page) => (page.file ? [page.file] : [])))
    papers.keep([...files].map((file) => ({ file, note, root, shared })))
  })
  $effect(() => () => papers.release())
  $effect(() => {
    const element = host
    if (!element) return
    store.heightOf = (node) => textHeight(element, node, { path: tab.note.path, trusted })
    return () => (store.heightOf = null)
  })
  $effect(() => {
    if (focused && store.editing === null) host?.focus({ preventScroll: true })
  })
  $effect(() => () => {
    store.halt()
  })
  let glass: { left: number; top: number } | null = null
  function glassNow(): { left: number; top: number } {
    if (glass) return glass
    queueMicrotask(() => (glass = null))
    return (glass = host?.getBoundingClientRect() ?? { left: 0, top: 0 })
  }
  function screenAt(event: { clientX: number; clientY: number }): Point {
    const box = glassNow()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }
  function planeAt(event: { clientX: number; clientY: number }): Point {
    const at = screenAt(event)
    return graphPoint(camera, width, height, at.x, at.y)
  }
  const contacts = new Contacts()
  const right = new RightPan()
  $effect(() => holdFreeScroll())
  const stylus = new Stylus(navigator)
  type Gesture =
    | ({ kind: 'draw'; id: number; page: string; began: number; on: Camera; leaves?: boolean } & Drawn<InkStroke>)
    | {
        kind: 'erase'
        id: number
        run: string
        last: Point
        lastScreen: Point
        whole: boolean
        reach: number
      }
    | { kind: 'lasso'; id: number; points: Point[]; cards?: boolean; sprung?: boolean; clicks?: boolean }
    | { kind: 'armed'; id: number; at: Point; screen: Point }
    | {
        kind: 'pan'
        id: number
        screen: Point
        from: Camera
        moved: boolean
        onSlot: boolean
        picks?: string
      }
    | { kind: 'drag'; id: number; from: Point; offset: Point; moved: boolean; writes?: { id: string; at: Point } }
    | { kind: 'pinch'; ids: [number, number]; screens: [Point, Point]; apart: number }
    | { kind: 'choose'; id: number; held: Chosen }
    | { kind: 'words'; id: number; from: Point; to: Point; screen: Point }
  let gesture = $state.raw<Gesture | null>(null)
  $effect(() => {
    store.holding = gesture !== null
  })
  let predicted = $state.raw<InkPoint[]>([])
  let sprung = $state(false)
  $effect(() => {
    if (!store.picked.length) sprung = false
  })
  $effect(() => {
    if (!host || !paper) return
    return withoutPalms({
      host,
      paper,
      hold: () => {
        const was = { camera, picked: store.picked, sprung }
        return () => {
          store.camera = was.camera
          store.picked = was.picked
          store.keepPicked()
          sprung = was.sprung
        }
      },
      drop: () => {
        if (chosenIn(host)) getSelection()?.removeAllRanges()
        menu.hide()
      },
    })
  })
  let pointing = $state.raw<Point | null>(null)
  let driver = $state.raw<{ id: number; touch: boolean; screen: Point; since: number } | null>(null)
  const live = $derived.by(() => {
    if (gesture?.kind !== 'draw') return null
    return gesture.stroke
  })
  const dragging = $derived(gesture?.kind === 'drag' ? gesture.offset : { x: 0, y: 0 })
  const shownInk = $derived.by(() => {
    follows(rubbed)
    const ink = dragging.x || dragging.y ? movedBy(canvas, store.picked, dragging.x, dragging.y).ink : canvas.ink
    return inkOnPaper(rubbing ? rubbing.over(ink) : ink, sheetsOfPaper, inkOfPaper)
  })
  const liveShown = $derived(live && liveOnPaper(live, sheetsOfPaper, inkOfPaper))
  const caught = $derived.by(() => {
    const wanted = new Set(store.picked)
    const strokes = canvas.ink.filter((one) => wanted.has(one.id)).map((one) => one.id)
    const box = pickedBox(canvas, sprung ? store.picked : strokes)
    if (!box) return null
    const slack = 12 * unit
    return {
      x: box.x - slack,
      y: box.y - slack,
      width: box.width + 2 * slack,
      height: box.height + 2 * slack,
    }
  })
  function sampleOf(event: PointerEvent, began: number): InkPoint {
    const point = planeAt(event)
    return {
      x: point.x,
      y: point.y,
      ...penFelt(event, stylus),
      t: Math.max(0, Math.round(event.timeStamp - began)),
    }
  }
  const inside = (point: Point, box: { x: number; y: number; width: number; height: number }): boolean =>
    point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height
  const coast = new Coast({
    camera: () => camera,
    pan: (dx, dy) => slid(dx, dy),
  })
  $effect(() => () => coast.stop())
  function slid(dx: number, dy: number) {
    store.camera = store.held({ ...camera, x: camera.x - dx / camera.scale, y: camera.y - dy / camera.scale })
  }
  const PEN_GONE = 1_500
  let floating = 0
  function gone(hand = false) {
    window.clearTimeout(floating)
    if (hand) pointing = null
  }
  function penFloats() {
    window.clearTimeout(floating)
    floating = window.setTimeout(() => gone(), PEN_GONE)
  }
  $effect(() => () => window.clearTimeout(floating))
  let doubting: { id: number; timer: number; event: PointerEvent } | null = null
  function stopDoubting(id?: number) {
    if (!doubting || (id !== undefined && doubting.id !== id)) return
    window.clearTimeout(doubting.timer)
    doubting = null
  }
  function endDoubting() {
    const was = doubting
    if (!was) return
    stopDoubting()
    cancelled(was.event)
  }
  $effect(() => () => stopDoubting())
  interface Tapping {
    id: number
    url: string | null
    paper: number
    sheet: string
  }
  let tapping: Tapping | null = null
  function linkUnder(event: PointerEvent): Tapping | null {
    const link = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('.link.live') : null
    if (!link) return null
    const url = link.dataset.url ?? null
    const paper = Number(link.dataset.paper ?? 0)
    if (!url && !paper) return null
    return { id: event.pointerId, url, paper, sheet: link.closest<HTMLElement>('.sheet')?.dataset.page ?? '' }
  }
  function follow(link: Tapping, event: PointerEvent) {
    if (link.url) {
      event.preventDefault()
      followHref(link.url, event)
      return
    }
    const file = pages.find((one) => one.id === link.sheet)?.file
    const at = pages.findIndex((one) => one.file === file && one.page === link.paper)
    if (at >= 0) store.turnTo(at + 1)
    else store.turnToPaper(link.paper)
  }
  function onpointerdown(event: PointerEvent) {
    if (event.target instanceof Element && event.target.closest('.orden-scrollbar')) return
    if (contacts.echo(event)) return
    const coasted = coast.stop()
    stopSnapping()
    tools.used()
    const { kind, asks } = kindOf(event)
    const pen = kind === 'pen'
    if (pen) endDoubting()
    if (event.button === 2 && !pen) {
      if (right.down(event)) {
        try {
          host?.setPointerCapture(event.pointerId)
        } catch {
          // The events keep coming; they are only not promised to this element.
        }
      }
      return
    }
    contacts.came(event.pointerId, { pen, asks })
    stylus.saw(event)
    if (pen) hand.sawPen()
    if (pen) brokenOff()
    const screen = screenAt(event)
    const one = gesture
    if (one && driver?.touch && kind === 'touch' && driver.id !== event.pointerId) {
      if (!takesOver(one.kind, driver.since, event.timeStamp)) return
      store.halt()
      if (one.kind === 'erase') unrub()
      predicted = []
      gesture = {
        kind: 'pinch',
        ids: [driver.id, event.pointerId],
        screens: [driver.screen, screen],
        apart: Math.hypot(screen.x - driver.screen.x, screen.y - driver.screen.y),
      }
      return
    }
    if (one) return
    const point = planeAt(event)
    if (store.editing !== null && !cards.some((node) => node.id === store.editing && inside(point, node))) {
      store.editing = null
    }
    if (kind === 'mouse' && !asks && onWords(event)) {
      contacts.went(event.pointerId)
      return
    }
    tapping = linkUnder(event)
    try {
      host?.setPointerCapture(event.pointerId)
    } catch {
      // The events keep coming; they are only not promised to this element.
    }
    driver = { id: event.pointerId, touch: kind === 'touch', screen, since: event.timeStamp }
    store.halt()
    if (event.target instanceof Element && event.target.closest('.words.live')) {
      event.preventDefault()
    }
    if (kind === 'pen' && !asks && onWords(event)) {
      if (choose(event.pointerId, event.clientX, event.clientY, false)) return
    }
    if (chosenIn(host)) getSelection()?.removeAllRanges()
    const page = pageAt(pages, point)
    const drawing = inks(kind, { penSeen: hand.penSeen, fingerDraws: hand.fingerDraws })
    const asked = asks ?? tools.which
    const tool = drawing || !INKING.has(asked) ? asked : 'select'
    const leaves = sprung && writable && kind !== 'touch' && asks !== 'erase' && asks !== 'hand'
    const grabs = leaves || (writable && page && (tool === 'lasso' || tool === 'select'))
    if (grabs && caught && inside(point, caught)) {
      gesture = {
        kind: 'drag',
        id: event.pointerId,
        from: point,
        offset: { x: 0, y: 0 },
        moved: false,
      }
      return
    }
    if (leaves) {
      sprung = false
      store.clearPicked()
    }
    if (pans(tool, !!page, writable) || !page) {
      gesture = {
        kind: 'pan',
        id: event.pointerId,
        screen,
        from: camera,
        moved: false,
        onSlot: !coasted && !!slot && writable && inside(point, slot),
      }
      return
    }
    if (tool === 'words') {
      const screen = { x: event.clientX, y: event.clientY }
      gesture = { kind: 'words', id: event.pointerId, from: point, to: point, screen }
      return
    }
    if (tool === 'draw') {
      const nib = tools.inkAt(camera.scale)
      gesture = {
        kind: 'draw',
        id: event.pointerId,
        page: page.id,
        began: event.timeStamp,
        on: camera,
        leaves,
        ...drawnFrom({ id: freshId(), ...nib, points: [sampleOf(event, event.timeStamp)] }),
      }
      return
    }
    if (tool === 'erase') {
      rubFrom(event, point, kind === 'touch')
      return
    }
    if (tool === 'lasso') {
      gesture = lassoFrom(event, point, asks !== null)
      return
    }
    const hit = cards.find((node) => inside(point, node))
    if (!hit) {
      store.clearPicked()
      gesture = {
        kind: 'pan',
        id: event.pointerId,
        screen,
        from: camera,
        moved: false,
        onSlot: false,
      }
      return
    }
    const held = grasp(hit.id, store, kind, 'pages')
    if (held === 'own') {
      driver = null
      if (host?.hasPointerCapture(event.pointerId)) host.releasePointerCapture(event.pointerId)
      return
    }
    if (held === 'pan') {
      gesture = { kind: 'pan', id: event.pointerId, screen, from: camera, moved: false, onSlot: false, picks: hit.id }
      return
    }
    const adding = event.shiftKey || event.ctrlKey
    if (!store.isPicked(hit.id)) {
      sprung = false
      store.pick(hit.id, adding)
    }
    gesture = {
      kind: 'drag',
      id: event.pointerId,
      from: point,
      offset: { x: 0, y: 0 },
      moved: false,
      ...(held === 'write' && !adding ? { writes: { id: hit.id, at: { x: event.clientX, y: event.clientY } } } : {}),
    }
  }
  const pickedWidth = $derived.by(() => {
    const stroke = canvas.ink.find((one) => store.isPicked(one.id))
    return stroke && shownWidth(stroke.size, camera.scale)
  })
  const ROOM = 72
  const overPicked = $derived.by(() => {
    const box = caught ?? pickedBox(canvas, pickedThings)
    if (!box || gesture || store.editing !== null || !writable) return null
    const left = width / 2 + (box.x + box.width / 2 - camera.x) * camera.scale
    const above = height / 2 + (box.y - camera.y) * camera.scale
    const under = height / 2 + (box.y + box.height - camera.y) * camera.scale
    const below = above < ROOM
    return { at: { x: left, y: below ? under : above }, below }
  })
  const pickedColour = $derived.by(() => {
    const card = cards.find((one) => store.isPicked(one.id))
    if (card) return card.color ?? null
    const first = canvas.ink.find((one) => store.isPicked(one.id))
    return !first || first.color === DEFAULT_INK ? null : first.color
  })
  function colourPicked(colour: string | null) {
    run.colour(store, colour ?? (cards.some((one) => store.isPicked(one.id)) ? null : DEFAULT_INK))
  }
  const pickedThings = $derived.by(() => {
    const paged = new Set(pages.map((page) => page.id))
    return store.picked.filter((id) => !paged.has(id))
  })
  const lone = $derived(writable ? loneText(canvas, store.picked) : null)
  function duplicatePicked() {
    if (writable) run.duplicate(store)
  }
  function deletePicked() {
    if (writable) run.remove(store, pickedThings)
  }
  async function runCommandRow(id: string) {
    const { runRow } = await import('../../commands/src/api')
    await runRow(id)
  }
  const command = (id: string, label: string, icon: IconNode): MenuEntry => ({
    label,
    icon,
    run: () => void runCommandRow(id),
  })
  function pagesMenu(point: Point): MenuEntry[] {
    const page = pageAt(pages, point)
    const picked = writable && pickedThings.length > 0
    const chosen = chosenIn(host)
    const groups: MenuEntry[][] = [
      chosen
        ? [
            {
              label: 'Copy',
              icon: Copy,
              hint: shortcuts.hint('fixed.copy'),
              run: () => void copyText(chosen),
            },
          ]
        : [],
      picked
        ? [
            {
              label: 'Duplicate',
              icon: CopyPlus,
              hint: shortcuts.hint('canvas.duplicate'),
              run: duplicatePicked,
            },
            { label: 'Delete', icon: Trash2, danger: true, run: deletePicked },
          ]
        : [],
      page && writable
        ? [
            {
              label: 'Add a page after this',
              icon: FilePlus,
              run: () => {
                const at = store.addPage(page.id)
                if (at) store.glideTo(at)
              },
            },
          ]
        : [],
      [
        { label: 'Fit width', icon: MoveHorizontal, run: () => store.fitAgain() },
        { label: 'Fit page', icon: Scan, run: () => store.fitPage() },
        { label: '100%', icon: ZoomIn, run: () => store.zoomTo(1) },
      ],
      [command('export-pdf', 'Export as PDF', Download), command('print', 'Print', Printer)],
    ]
    return groups.filter((one) => one.length).flatMap((one, index) => (index ? [DIVIDER, ...one] : one))
  }
  function showMenu(event: MouseEvent) {
    menu.show(event, pagesMenu(planeAt(event)), {
      title: 'Pages',
      near: viewport.touch,
    })
  }
  function oncontextmenu(event: MouseEvent) {
    event.preventDefault()
    if (right.ownsMenu(event.timeStamp)) return
    const kind = (event as PointerEvent).pointerType
    if (kind === 'touch' || kind === 'pen') return
    showMenu(event)
  }
  function choose(id: number, x: number, y: number, word: boolean): boolean {
    const at = caretAt(document, x, y)
    const selection = getSelection()
    if (!at || !selection) return false
    const held = word ? wordAround(at) : { from: at, to: at }
    chooseTo(selection, held, at)
    gesture = { kind: 'choose', id, held }
    return true
  }
  function held(event: MouseEvent) {
    const busy = gesture?.kind
    if (busy === 'draw' || busy === 'erase' || busy === 'lasso' || busy === 'choose') return
    const one = gesture
    if (
      one?.kind === 'pan' &&
      !one.moved &&
      driver?.touch &&
      tools.which === 'select' &&
      document.elementFromPoint(event.clientX, event.clientY)?.closest('.words.live') &&
      choose(one.id, event.clientX, event.clientY, true)
    ) {
      return
    }
    const at = planeAt(event)
    gesture =
      one?.kind === 'pan' && !one.moved && driver?.touch && writable && pageAt(pages, at)
        ? { kind: 'armed', id: one.id, at, screen: { x: event.clientX, y: event.clientY } }
        : null
    showMenu(event)
  }
  const lassoFrom = (event: PointerEvent, point: Point, sprung: boolean): Gesture => ({
    kind: 'lasso',
    id: event.pointerId,
    points: [point],
    cards: sprung,
    sprung,
    clicks: event.button === 1,
  })
  function rubFrom(event: PointerEvent, point: Point, touch: boolean) {
    const whole = pens.eraser.whole !== event.shiftKey
    const wide = rubReach(pens.eraser, whole, touch)
    const erasing = {
      kind: 'erase' as const,
      id: event.pointerId,
      run: freshId(),
      last: point,
      lastScreen: screenAt(event),
      whole,
      reach: wide * unit,
    }
    gesture = erasing
    rub([point], erasing)
  }
  function onpointermove(event: PointerEvent) {
    stopDoubting(event.pointerId)
    pointing = planeAt(event)
    if (event.pointerType === 'pen' && hovering(event)) penFloats()
    if (hovering(event) && host?.hasPointerCapture(event.pointerId)) {
      host.releasePointerCapture(event.pointerId)
    }
    if (right.holds(event)) {
      const by = right.move(event)
      if (by) slid(by.dx, by.dy)
      return
    }
    const one = gesture
    if (!one) return
    if (one.kind === 'choose') {
      const at = one.id === event.pointerId ? caretAt(document, event.clientX, event.clientY) : null
      const selection = getSelection()
      if (at && selection) chooseTo(selection, one.held, at)
      return
    }
    const screen = screenAt(event)
    if (one.kind === 'pinch') {
      const which = one.ids.indexOf(event.pointerId)
      if (which < 0) return
      const screens: [Point, Point] = which === 0 ? [screen, one.screens[1]] : [one.screens[0], screen]
      const apart = Math.hypot(screens[1].x - screens[0].x, screens[1].y - screens[0].y)
      const middle = { x: (screens[0].x + screens[1].x) / 2, y: (screens[0].y + screens[1].y) / 2 }
      const was = {
        x: (one.screens[0].x + one.screens[1].x) / 2,
        y: (one.screens[0].y + one.screens[1].y) / 2,
      }
      store.camera = store.held({
        ...camera,
        x: camera.x - (middle.x - was.x) / camera.scale,
        y: camera.y - (middle.y - was.y) / camera.scale,
      })
      if (one.apart > 0 && Math.abs(apart - one.apart) > 0.5) {
        store.zoomAt(middle, apart / one.apart)
      }
      gesture = { ...one, screens, apart }
      return
    }
    if (one.id !== event.pointerId) return
    if (driver?.id === event.pointerId) driver = { ...driver, screen }
    if (hovering(event) || !contacts.has(event.pointerId)) {
      contacts.went(event.pointerId)
      finish()
      return
    }
    const point = planeAt(event)
    if (one.kind === 'draw' && writable) {
      const now = kindOf(event)
      const turned = contacts.turned(event.pointerId, {
        pen: now.kind === 'pen',
        asks: now.asks,
      })
      if (turned?.asks) {
        predicted = []
        if (turned.asks === 'erase') rubFrom(event, point, false)
        else if (turned.asks === 'lasso') gesture = lassoFrom(event, point, true)
        else gesture = { kind: 'pan', id: event.pointerId, screen, from: camera, moved: false, onSlot: false }
        return
      }
    }
    if (one.kind === 'pan') {
      const wanted = {
        x: one.from.x - (screen.x - one.screen.x) / camera.scale,
        y: one.from.y - (screen.y - one.screen.y) / camera.scale,
      }
      store.camera = store.held({ ...camera, ...wanted })
      if (event.pointerType !== 'mouse') coast.track(event.pointerId, event.clientX, event.clientY, event.timeStamp)
      const moved = one.moved || Math.hypot(screen.x - one.screen.x, screen.y - one.screen.y) > A_TWITCH
      if (moved !== one.moved) gesture = { ...one, moved }
      return
    }
    if (one.kind === 'draw' && !sameView(one.on, camera)) {
      finish()
      return
    }
    if (one.kind === 'draw') {
      const sampled = (events: PointerEvent[]) => events.map((each) => sampleOf(each, one.began))
      const now = { ...one, ...drawnOn(one, sampled(samplesOf(event))) }
      const guessed = 'getPredictedEvents' in event ? sampled(event.getPredictedEvents()) : []
      gesture = now
      predicted = leadPoint(now.samples.at(-2), now.samples.at(-1), guessed)
      return
    }
    if (one.kind === 'erase') {
      const now = { at: point, screen: screenAt(event) }
      const before = { at: one.last, screen: one.lastScreen }
      rub(rubbedBetween(before, now, camera.scale, one.reach), one)
      gesture = { ...one, last: now.at, lastScreen: now.screen }
      return
    }
    if (one.kind === 'lasso') {
      gesture = { ...one, points: [...one.points, point] }
      return
    }
    if (one.kind === 'words') {
      gesture = { ...one, to: point }
      return
    }
    if (one.kind === 'armed') {
      if (event.pointerId !== one.id) return
      if (Math.hypot(event.clientX - one.screen.x, event.clientY - one.screen.y) <= A_TWITCH) return
      menu.hide()
      gesture = { kind: 'lasso', id: one.id, points: [one.at, point], cards: true }
      return
    }
    const offset = { x: point.x - one.from.x, y: point.y - one.from.y }
    const moved = one.moved || Math.hypot(offset.x, offset.y) * camera.scale > A_TWITCH
    gesture = { ...one, offset, moved }
  }
  function onpointerup(event: PointerEvent) {
    const link = tapping?.id === event.pointerId ? tapping : null
    if (link) tapping = null
    stopDoubting(event.pointerId)
    contacts.went(event.pointerId)
    const lifted = right.up(event)
    if (lifted) {
      if (host?.hasPointerCapture(event.pointerId)) host.releasePointerCapture(event.pointerId)
      if (lifted === 'menu') showMenu(event)
      return
    }
    const one = gesture
    if (one?.kind === 'pinch') {
      const which = one.ids.indexOf(event.pointerId)
      if (which < 0) return
      const left = which === 0 ? 1 : 0
      const id = one.ids[left]
      const screen = one.screens[left]
      if (!contacts.has(id)) {
        finish()
        return
      }
      gesture = { kind: 'pan', id, screen, from: camera, moved: true, onSlot: false }
      driver = { id, touch: true, screen, since: event.timeStamp }
      return
    }
    if (one?.kind === 'choose' && one.id === event.pointerId) {
      finish()
      if (chosenIn(host)) showMenu(event)
      return
    }
    if (one?.id === event.pointerId) finish(planeAt(event))
    const still =
      one?.kind === 'pan' ? !one.moved : one?.kind === 'lasso' && one.clicks && tapped(one.points, camera.scale)
    if (link && still && one?.id === event.pointerId) follow(link, event)
    if (one?.kind === 'pan' && one.moved && one.id === event.pointerId) coast.release(event.pointerId, event.timeStamp)
    if (event.pointerType === 'touch') gone()
    else if (event.pointerType === 'pen') penFloats()
  }
  function onpointercancel(event: PointerEvent) {
    const one = gesture
    if (one && one.kind !== 'pinch' && one.id === event.pointerId && kindOf(event).kind === 'pen') {
      endDoubting()
      doubting = { id: event.pointerId, timer: window.setTimeout(endDoubting, GRACE), event }
      return
    }
    cancelled(event)
  }
  function cancelled(event: PointerEvent) {
    if (tapping?.id === event.pointerId) tapping = null
    contacts.went(event.pointerId)
    right.cancel(event.pointerId)
    coast.forget()
    gone()
    const one = gesture
    const mine = one?.kind === 'pinch' ? one.ids.includes(event.pointerId) : one?.id === event.pointerId
    if (!mine) return
    const chose = one?.kind === 'choose' || driver?.touch
    brokenOff()
    if (chose && chosenIn(host)) showMenu(placed(event))
  }
  function placed(event: PointerEvent): MouseEvent {
    if (event.clientX || event.clientY) return event
    const box = getSelection()?.getRangeAt(0).getBoundingClientRect()
    return new MouseEvent('contextmenu', { clientX: box?.left ?? 0, clientY: box?.bottom ?? 0 })
  }
  const sameView = (one: Camera, other: Camera): boolean =>
    one.x === other.x && one.y === other.y && one.scale === other.scale
  function brokenOff() {
    const one = gesture
    if (one?.kind === 'draw' && !driver?.touch) {
      gesture = { ...one, leaves: true }
      finish()
      return
    }
    if (one?.kind === 'erase') {
      if (driver?.touch) unrub()
      else rubOut(one.run)
    }
    gesture = null
    driver = null
    predicted = []
  }
  function finish(lift: Point | null = null) {
    const one = gesture
    gesture = null
    driver = null
    predicted = []
    if (!one) return
    if (one.kind === 'pan' || one.kind === 'pinch') {
      if (one.kind === 'pan' && one.onSlot && !one.moved) madePage()
      if (one.kind === 'pan' && one.picks && !one.moved) {
        sprung = false
        store.pick(one.picks)
      }
      return
    }
    if (one.kind === 'erase') {
      rubOut(one.run)
      return
    }
    if (one.kind === 'draw') {
      const drawn = drawnTo(one, sameView(one.on, camera) ? lift : null)
      if (one.leaves && tapped(drawn.points, camera.scale)) return
      const stroke = tidied(drawn, camera.scale)
      if (stroke.points.length) store.edit((canvas) => withStroke(canvas, stroke))
      tools.done()
      return
    }
    if (one.kind === 'words') {
      if (tapped([one.from, one.to], camera.scale)) writeText(store, one.from, one.screen)
      else putWords(store, rectBetween(one.from, one.to))
      return
    }
    if (one.kind === 'lasso') {
      const ink = strokesInLasso(canvas.ink, one.points)
      store.pickAll(one.cards ? [...cardsInLasso(cards, one.points), ...ink] : ink)
      sprung = one.sprung === true && store.picked.length > 0
      if (sprung) store.editing = null
      return
    }
    if (one.kind === 'drag' && one.moved) {
      store.edit((canvas) => movedBy(canvas, store.picked, one.offset.x, one.offset.y))
    } else if (one.kind === 'drag' && one.writes && writable) {
      run.writeAt(store, one.writes.id, one.writes.at)
    }
  }
  const index = new InkIndex()
  let rubbing: Rubbing | null = null
  let rubbed = $state(0)
  function rub(ats: readonly Point[], by: { run: string; reach: number; whole: boolean }) {
    if (store.readOnly) return
    rubbing ??= new Rubbing(index)
    if (rubbing.rub(canvas.ink, ats, by.reach, by.whole)) rubbed++
  }
  function unrub() {
    rubbing = null
    rubbed++
  }
  function rubOut(run: string) {
    const done = rubbing
    unrub()
    if (done?.touched) store.edit((canvas) => ({ ...canvas, ink: [...done.over(canvas.ink)] }), run)
  }
  function madePage() {
    const number = store.addPage()
    if (!number) return
    store.glideTo(number)
    tick()
    said.say(`Page ${number}`)
  }
  let bar: { moved(): void; stop(): void } | null = null
  $effect(() => {
    const element = host
    if (!element) return
    const one = untrack(() =>
      surfaceScrollbar(element, {
        content: () => (store.range.last - store.range.first) * store.camera.scale + store.pane.height,
        visible: () => store.pane.height,
        at: () => (store.camera.y - store.range.first) * store.camera.scale,
        to: (at) => {
          store.halt()
          store.camera = store.held({ ...store.camera, y: store.range.first + at / store.camera.scale })
        },
      }),
    )
    bar = one
    return () => {
      one.stop()
      if (bar === one) bar = null
    }
  })
  const scrolled = $derived([camera.y, camera.scale, store.pane.height, store.tall].join(' '))
  $effect(() => {
    if (scrolled) bar?.moved()
  })
  $effect(() => {
    const element = host
    if (!element) return
    return heldGestures(element, (at, by) => {
      stopSnapping()
      store.halt()
      store.zoomAt(screenAt(at), by)
    })
  })
  const SCROLL_STILL = 160
  let wheeled = { x: 0, y: 0, timer: 0 }
  function stopSnapping() {
    window.clearTimeout(wheeled.timer)
    wheeled = { x: 0, y: 0, timer: 0 }
  }
  $effect(() => stopSnapping)
  function scrolledBy(by: { x: number; y: number }) {
    window.clearTimeout(wheeled.timer)
    const x = wheeled.x + Math.abs(by.x)
    const y = wheeled.y + Math.abs(by.y)
    const timer = window.setTimeout(() => {
      stopSnapping()
      if (y > x && !gesture) store.snapToPage()
    }, SCROLL_STILL)
    wheeled = { x, y, timer }
  }
  function onwheel(event: WheelEvent) {
    event.preventDefault()
    coast.stop()
    if (event.ctrlKey || event.metaKey) {
      store.halt()
      stopSnapping()
      if (!pinching()) store.glideAt(screenAt(event), ctrlWheelZoom(event), wheelEase(event))
      return
    }
    const notched = freeScroll.notched(event)
    const by = freeScroll.wheel(event)
    store.scrollBy(by, notched)
    scrolledBy(by)
  }
  function onpaste(event: ClipboardEvent) {
    if (!writable || !clips(store, event)) return
    const at = pointing && pageAt(pages, pointing) ? pointing : { x: camera.x, y: camera.y }
    pasteText(store, event, at, true)
  }
  function keyed(event: KeyboardEvent) {
    if (store.editing !== null || typing(event.target)) return
    if (shortcuts.pressed('canvas.find', event)) {
      event.preventDefault()
      finding = true
      askedFind++
      return
    }
    const wanted = toolPressed(event)
    if (wanted && PAPER_TOOLS.has(wanted)) {
      event.preventDefault()
      tools.pressed(wanted, event)
      return
    }
    for (const [id, run] of [
      ['pages.zoom.in', () => store.zoomBy(NOTCH)],
      ['pages.zoom.out', () => store.zoomBy(1 / NOTCH)],
      ['pages.fit', () => store.fitAgain()],
      ['pages.fit.page', () => store.fitPage()],
      ['pages.add', () => madePage()],
    ] as const) {
      if (!shortcuts.pressed(id, event)) continue
      event.preventDefault()
      store.halt()
      run()
      return
    }
    if (shortcuts.pressed('edit.select-all', event)) {
      event.preventDefault()
      chooseAllWords()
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
      return
    }
    if (shortcuts.pressed('canvas.duplicate', event) && pickedThings.length) {
      event.preventDefault()
      duplicatePicked()
      return
    }
    if (writable && pickedThings.length && nudged(store, event)) {
      event.preventDefault()
      return
    }
    if (event.key === 'Delete' || event.key === 'Backspace') {
      if (!store.picked.length || !writable) return
      event.preventDefault()
      deletePicked()
      return
    }
    if (event.key === 'PageDown' || event.key === 'PageUp') {
      event.preventDefault()
      store.halt()
      store.turnTo(showing + (event.key === 'PageDown' ? 1 : -1))
      return
    }
    if (event.key === 'Escape') {
      store.clearPicked()
      if (chosenIn(host)) getSelection()?.removeAllRanges()
    }
  }
  function chooseAllWords() {
    const page = pages[showing - 1]
    const sheet = page ? host?.querySelector(`.sheet[data-page="${CSS.escape(page.id)}"]`) : null
    const layer = sheet?.querySelector('.words')
    const selection = getSelection()
    selection?.removeAllRanges()
    if (layer?.textContent.trim()) selection?.selectAllChildren(layer)
  }
  const onWords = (event: MouseEvent): boolean =>
    tools.which === 'select' &&
    event.target instanceof Element &&
    event.target.closest('.words') !== null &&
    !(caught && inside(planeAt(event), caught))
  function ondblclick(event: MouseEvent) {
    if (onWords(event)) return
    if (tools.which !== 'select' && tools.which !== 'hand') return
    const point = planeAt(event)
    const card = tools.which === 'select' && writable ? cards.find((node) => inside(point, node)) : undefined
    if (card && run.writeAt(store, card.id, { x: event.clientX, y: event.clientY })) return
    store.halt()
    const fitted = store.fitted
    if (fitted && Math.abs(camera.scale - fitted) < fitted * 0.005) store.fitPage()
    else store.fitAgain()
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  class="pages"
  data-gesture={gesture?.kind}
  bind:this={host}
  tabindex="0"
  role="application"
  aria-roledescription="Pages"
  aria-label="{pages.length} pages"
  {onpointerdown}
  {onpointermove}
  {onpointerup}
  {onpointercancel}
  onpointerleave={(event) => gone(event.pointerType === 'mouse')}
  {onwheel}
  {@attach tabKeys(
    () => focused,
    keyed,
    (event) => tools.released(event),
  )}
  {ondblclick}
  {oncontextmenu}
  oncopy={(event) => !chosenIn(host) && copyPicked(store, event, pickedThings)}
  oncut={(event) => writable && !chosenIn(host) && copyPicked(store, event, pickedThings) && deletePicked()}
  {onpaste}
  use:middleDrag
  use:longPress={held}
  style:cursor={!viewport.touch && tools.which === 'lasso' ? 'crosshair' : undefined}
>
  <div
    class="column"
    class:moving={!still}
    bind:this={paper}
    style:transform="translate({width / 2 - camera.x * camera.scale}px, {height / 2 - camera.y * camera.scale}px) scale({camera.scale})"
  >
    {#each near as page, at (page.id)}
      <PagesPage
        {page}
        number={sight.from + at + 1}
        {unit}
        notePath={tab.note.path}
        root={workspace.rootHolding(tab.note.path)}
        shared={tab.note.shared}
        {seen}
        {still}
        selectable={tools.which === 'select'}
        following={tools.which === 'select' || tools.which === 'hand'}
        sought={page.file === backing && page.page ? (soughtOn.get(page.page) ?? NO_HITS) : NO_HITS}
        current={shownHit && shownHit.paper === page.page && page.file === backing ? shownHit.at : null}
        onfound={foundAt}
        marks={page.file === backing && page.page ? (marksOn.get(page.page) ?? NO_MARKS) : NO_MARKS}
      />
    {/each}

    {#if slot}
      <PagesSlot box={slot} {unit} />
    {/if}

    {#if gesture?.kind === 'lasso' && gesture.points.length > 1}
      <CanvasLasso points={gesture.points} {unit} />
    {/if}

    {#if gesture?.kind === 'erase'}
      <CanvasRubbing at={gesture.last} reach={gesture.reach * camera.scale} whole={gesture.whole} {unit} />
    {/if}

    {#each cards as node (node.id)}
      <CanvasNode
        {node}
        canvasPath={tab.note.path}
        {trusted}
        vault={sharedFromVault(tab.note)}
        root={workspace.rootHolding(tab.note.path)}
        picked={store.isPicked(node.id)}
        paper={onPaper(node, sheetsOfPaper)}
        editing={store.editing === node.id}
        caret={store.caret?.id === node.id ? store.caret : null}
        readOnly={store.readOnly}
        offset={store.isPicked(node.id) ? dragging : { x: 0, y: 0 }}
        scale={camera.scale}
        {seen}
        ontext={(text: string) => store.write(node.id, text)}
        onleave={() => (store.editing = null)}
      />
    {/each}

    {#if lone && !gesture}
      <SideGrips
        box={lone}
        {unit}
        least={LEAST_TEXT}
        onwide={(wide: { x: number; width: number }, pull: string) =>
          store.edit((canvas) => withWidth(canvas, lone.id, wide), pull)}
      />
    {/if}

    {#if gesture?.kind === 'words' && !tapped([gesture.from, gesture.to], camera.scale)}
      {@const wide = rectBetween(gesture.from, gesture.to)}
      <div
        class="pulling"
        style:left="{wide.x}px"
        style:top="{wide.y}px"
        style:width="{wide.width}px"
        style:height="{wide.height}px"
        style:border-width="{unit}px"
      ></div>
    {/if}

    {#if store.hands.length}
      <CanvasHands
        hands={store.hands}
        {unit}
        {palette}
        {camera}
        {width}
        {height}
        ongo={(at: { x: number; y: number }) => (store.camera = { ...camera, x: at.x, y: at.y })}
      />
    {/if}
  </div>

  <CanvasInk
    ink={shownInk}
    live={liveShown}
    ahead={predicted}
    {camera}
    {width}
    {height}
    picked={store.pickedSet}
    {palette}
  />

  <PagesZoom zoom={camera.scale} />

  {#if overPicked}
    <CanvasPicked
      at={overPicked.at}
      below={overPicked.below}
      colour={pickedColour}
      size={pickedWidth}
      recent={pens.held.recent}
      grouping={null}
      oncolour={colourPicked}
      onsize={(size: number, drag: string) =>
        store.edit((canvas) => sized(canvas, store.picked, drawnWidth(size, camera.scale)), drag)}
      words={wordsLook(canvas, store.picked)}
      onwords={(change: WordsChange) => store.edit((canvas) => wordsChanged(canvas, store.picked, change))}
      onduplicate={duplicatePicked}
      ondelete={deletePicked}
      ongroup={() => undefined}
      onmore={(event: MouseEvent) => showMenu(event)}
    />
  {/if}

  {#if finding}
    <CanvasFind
      {canvas}
      hits={found}
      asked={askedFind}
      {marking}
      onmarking={(on: boolean) => (marking = on)}
      onterm={seek}
      onpick={pickFound}
      onclose={stopFinding}
    />
  {/if}

  {#if !lockState}
    <CanvasBar
      canundo={store.canUndo}
      canredo={store.canRedo}
      places={false}
      onundo={() => store.undo()}
      onredo={() => store.redo()}
      onerase={() => run.eraseAll(store)}
      onroom={(room: BarRoom) => store.besideBar(room)}
      sheet={templated ? { icon: PATTERN_ICONS[templated.pattern], title: 'Page', panel: template } : undefined}
    />
  {/if}
</div>

{#snippet template()}
  {#if templated}
    <PagesTemplate
      page={templated}
      onchange={(change: { pattern?: Pattern; spacing?: Spacing }) =>
        store.edit((canvas) => reshaped(canvas, templated.id, change))}
    />
  {/if}
{/snippet}

<style>
  .pages {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: clip;
    background: var(--page-ground, var(--surface-2));
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    -webkit-tap-highlight-color: transparent;
    outline: none;
  }
  .column {
    position: absolute;
    inset: 0;
    transform-origin: 0 0;
  }
  .column.moving {
    will-change: transform;
  }
  .pulling {
    position: absolute;
    border: 1px dashed var(--accent);
    pointer-events: none;
  }
</style>
