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
  import { said, surfaceScrollbar, tabKeys, viewport, DIVIDER, menu, type MenuEntry } from '../../ui-kit/src/api'
  import { untrack } from 'svelte'
  import {
    type Asked,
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
    type Hit,
    holdFreeScroll,
    LEAST_TEXT,
    matches,
    middleDrag,
    NOTHING,
    nudged,
    pasteText,
    pens,
    Pointing,
    putWords,
    run,
    shownWidth,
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
  import { ctrlWheelZoom, heldGestures, intoSight, NOTCH, pinching, turnOf, wheelEase } from '../../camera/src/api'
  import {
    DEFAULT_INK,
    movedBy,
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
    sized,
    type WordsChange,
    wordsChanged,
    wordsLook,
    withWidth,
  } from '../../plane/src/api'
  import type { Canvas, Pattern, Spacing } from '@orden/markdown/canvas'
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

  const { tab, focused }: { tab: Tab; focused: boolean } = $props()
  const store = untrack(() => new PagesStore(tab))
  untrack(() => {
    const file = store.pages.find((one) => one.file)?.file
    const note = tab.note.path
    if (file) paperAhead({ file, note, root: workspace.rootHolding(note), shared: tab.note.shared })
  })
  const A_MARGIN = 24
  const PAPER_TOOLS: ReadonlySet<Tool> = new Set<Tool>(['select', 'hand', 'draw', 'erase', 'lasso', 'words'])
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
  const pointing: Pointing = new Pointing({
    store,
    host: () => host,
    paper: () => paper,
    size: () => ({ width, height }),
    sheet: () => [camera.x, camera.y, camera.scale].join(' '),
    inkBox: () => (writable ? pickedInk : null),
    aspect: () => false,
    hit: hitFor,
    hover: () => undefined,
    sketch: () => sketched,
    aim: () => null,
    pan: (dx, dy) => {
      store.camera = store.held({ ...camera, x: camera.x - dx / camera.scale, y: camera.y - dy / camera.scale })
    },
    apply,
    menu: menuAt,
    drop: () => {
      if (chosenIn(host)) getSelection()?.removeAllRanges()
      menu.hide()
    },
  })
  const gesture = $derived(pointing.gesture)
  $effect(() => {
    rooms.drawing(tab.note.key, store)
    return () => {
      store.gone()
      rooms.drawing(tab.note.key, null)
    }
  })
  $effect(() => {
    store.shared?.hand(pointing.at, pointing.live)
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
  $effect(() => holdFreeScroll())
  const STAYS = { x: 0, y: 0 }
  const dragging = $derived.by(() => {
    if (gesture?.kind === 'drag') return { x: gesture.dx, y: gesture.dy }
    return gesture?.kind === 'ink' ? { x: gesture.to.x - gesture.from.x, y: gesture.to.y - gesture.from.y } : STAYS
  })
  const sketched = $derived.by(() => {
    const [{ x, y }, { picked }] = [dragging, store]
    return x || y ? (base: Canvas) => movedBy(base, picked, x, y) : pointing.sketch
  })
  const shownInk = $derived(inkOnPaper(sketched(canvas).ink, sheetsOfPaper, inkOfPaper))
  const liveShown = $derived(pointing.live && liveOnPaper(pointing.live, sheetsOfPaper, inkOfPaper))
  const pickedInk = $derived.by(() => {
    if (pointing.machine.caught) return pickedBox(canvas, store.picked)
    return pickedBox(
      canvas,
      canvas.ink.filter((one) => store.isPicked(one.id)).map((one) => one.id),
    )
  })
  const caught = $derived.by(() => {
    if (!pickedInk) return null
    const { x, y, width, height } = pickedInk
    const slack = 12 * unit
    return { x: x - slack, y: y - slack, width: width + 2 * slack, height: height + 2 * slack }
  })
  const inside = (point: Point, box: { x: number; y: number; width: number; height: number }): boolean =>
    point.x >= box.x && point.x <= box.x + box.width && point.y >= box.y && point.y <= box.y + box.height
  function printed(point: Point, over: EventTarget | null): 'words' | 'link' | 'slot' | null {
    if (slot && writable && inside(point, slot)) return 'slot'
    if (!(over instanceof Element)) return null
    if (over.closest('.link.live')) return 'link'
    return over.closest('.words.live') && caretOver(point) ? 'words' : null
  }
  function hitFor(point: Point, _coarse: boolean, over: EventTarget | null): Hit {
    const node = cards.find((one) => inside(point, one))?.id ?? null
    const ink = writable && caught && inside(point, caught) ? 'inside' : null
    const page = { on: ink ? null : printed(point, over), pans: !writable || !pageAt(pages, point) }
    return { ...NOTHING, node, ink, page }
  }
  function apply(effect: Asked, event?: PointerEvent) {
    switch (effect.do) {
      case 'place':
        writeText(store, effect.at, pointing.inWindow(effect.at))
        break
      case 'pull':
        putWords(store, rectBetween(effect.from, effect.to))
        break
      case 'zoom':
        store.zoomAt(effect.at, effect.by)
        break
      case 'page':
        madePage()
        break
      case 'follow':
        if (event) follow(effect.at, event)
        break
      case 'choose':
        choose(effect.at, effect.from)
        break
      case 'chosen':
        if (chosenIn(host)) menuAt(effect.at)
        break
      case 'turn':
      case 'connect':
      case 'reconnect':
        break
    }
  }
  function follow(point: Point, event: PointerEvent) {
    const { x, y } = pointing.inWindow(point)
    const link = document.elementFromPoint(x, y)?.closest<HTMLElement>('.link.live')
    if (link?.dataset.url) {
      followHref(link.dataset.url, event)
      return
    }
    const paper = Number(link?.dataset.paper ?? 0)
    if (!paper) return
    const sheet = link?.closest<HTMLElement>('.sheet')?.dataset.page
    const file = pages.find((one) => one.id === sheet)?.file
    const at = pages.findIndex((one) => one.file === file && one.page === paper)
    if (at >= 0) store.turnTo(at + 1)
    else store.turnToPaper(paper)
  }
  function onpointerdown(event: PointerEvent) {
    const { target } = event
    if (target instanceof Element && target.closest('.orden-scrollbar')) return
    stopSnapping()
    pointing.down(event)
    if (!pointing.gesture) return
    store.halt()
    if (target instanceof Element && target.closest('.words.live')) event.preventDefault()
    if (pointing.gesture.kind !== 'choose' && chosenIn(host)) getSelection()?.removeAllRanges()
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
    menu.show(event, pagesMenu(pointing.planeAt(event)), {
      title: 'Pages',
      near: viewport.touch,
    })
  }
  function menuAt(point: Point | null, buttons = 0) {
    const chosen = point ? undefined : getSelection()?.getRangeAt(0).getBoundingClientRect()
    const { x, y } = point ? pointing.inWindow(point) : { x: chosen?.left ?? 0, y: chosen?.bottom ?? 0 }
    showMenu(new MouseEvent('contextmenu', { clientX: x, clientY: y, buttons }))
  }
  function oncontextmenu(event: MouseEvent) {
    event.preventDefault()
    if (pointing.ownsMenu(event)) return
    const kind = (event as PointerEvent).pointerType
    if (kind === 'touch' || kind === 'pen') return
    showMenu(event)
  }
  function caretOver(point: Point) {
    const { x, y } = pointing.inWindow(point)
    return caretAt(document, x, y)
  }
  let pressedWords: Chosen | null = null
  function choose(point: Point, from?: 'caret' | 'word') {
    const at = caretOver(point)
    const selection = getSelection()
    if (from) pressedWords = at && (from === 'word' ? wordAround(at) : { from: at, to: at })
    if (at && selection && pressedWords) chooseTo(selection, pressedWords, at)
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
      store.zoomAt(pointing.screenAt(at), by)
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
    pointing.halt()
    if (event.ctrlKey || event.metaKey) {
      store.halt()
      stopSnapping()
      if (!pinching()) store.glideAt(pointing.screenAt(event), ctrlWheelZoom(event), wheelEase(event))
      return
    }
    const notched = freeScroll.notched(event)
    const by = freeScroll.wheel(event)
    store.scrollBy(by, notched)
    scrolledBy(by)
  }
  function onpaste(event: ClipboardEvent) {
    if (!writable || !clips(store, event)) return
    const { at: hand } = pointing
    const at = hand && pageAt(pages, hand) ? hand : { x: camera.x, y: camera.y }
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
  function ondblclick(event: MouseEvent) {
    const point = pointing.planeAt(event)
    if (hitFor(point, false, event.target).page?.on === 'words') return
    if (tools.which !== 'select' && tools.which !== 'hand') return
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
  onpointermove={pointing.move}
  onpointerup={pointing.up}
  onpointercancel={pointing.cancel}
  onpointerleave={(event) => pointing.gone(event.pointerType === 'mouse')}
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

    {#if pointing.lasso.length > 1}
      <CanvasLasso points={pointing.lasso} {unit} />
    {/if}

    {#if pointing.eraser}
      <CanvasRubbing {...pointing.eraser} {unit} />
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

    {#if gesture?.kind === 'pull' && !tapped([gesture.from, gesture.to], camera.scale)}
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
    ahead={pointing.ahead}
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
