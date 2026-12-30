<script module lang="ts">
  const commands = onceLoaded(() => import('../../commands/src/api'))
</script>

<script lang="ts">
  import { onceLoaded, pressLoaded } from '@orden/contracts'
  import Copy from 'lucide/dist/esm/icons/copy.mjs'
  import CopyPlus from 'lucide/dist/esm/icons/copy-plus.mjs'
  import Download from 'lucide/dist/esm/icons/download.mjs'
  import FilePlus from 'lucide/dist/esm/icons/file-plus.mjs'
  import MoveHorizontal from 'lucide/dist/esm/icons/move-horizontal.mjs'
  import Printer from 'lucide/dist/esm/icons/printer.mjs'
  import Scan from 'lucide/dist/esm/icons/scan.mjs'
  import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
  import ZoomIn from 'lucide/dist/esm/icons/zoom-in.mjs'
  import { frontTakes, hear, menu, type MenuEntry, said, scrollbar, tabKeys, viewport } from '../../ui-kit/src/api'
  import { untrack } from 'svelte'
  import {
    arriving,
    barOver,
    boxStyle,
    type BarRoom,
    CanvasBar,
    CanvasFind,
    CanvasHands,
    CanvasInk,
    CanvasLasso,
    CanvasNode,
    CanvasPicked,
    TextGrips,
    CanvasRubbing,
    clips,
    copiesOnBar,
    copyPicked,
    atRest,
    eachFrame,
    hand,
    matches,
    middleDrag,
    modifierMark,
    nudged,
    pasteText,
    Pointing,
    putWords,
    run,
    sections,
    Stage,
    toolPressed,
    tools,
    typing,
    undoKeys,
    writeText,
  } from '../../canvas/src/api'
  import PagesPage from './PagesPage.svelte'
  import PagesTemplate from './PagesTemplate.svelte'
  import { PATTERN_ICONS } from './templates'
  import PagesSlot from './PagesSlot.svelte'
  import PagesZoom from './PagesZoom.svelte'
  import { ctrlWheelZoom, heldGestures, NOTCH, pinching, wheelEase } from '../../camera/src/api'
  import {
    type Asked,
    type Hit,
    NOTHING,
    tapped,
    type Tool,
    type Box,
    bounds,
    DEFAULT_INK,
    fingerInks,
    grown,
    movedBy,
    pickedBox,
    type Point,
    rectBetween,
    isPaper,
    leanOf,
    loneText,
    onPaper,
    overlaps,
    strokeBox,
    within,
  } from '../../plane/src/api'
  import type { Canvas, PageNode, Pattern, Spacing } from '@orden/markdown/canvas'
  import { copyText, tick } from '../../ui-controls/src/api'
  import { pageAt, reshaped } from '@orden/markdown/pages'
  import { forReader, samePath, stillness } from '../../platform/src/api'
  import {
    loadHighlights,
    marksFromOutside,
    outlineOf,
    paperAhead,
    paperEdition,
    paperPathOf,
    sameOutline,
    PapersHeld,
    textsFrom,
  } from '../../pdf/src/api'
  import { Choosing, chosenAt, chosenIn, type Grain, letGo } from './choose'
  import { type PageHit, PageHits, PageText } from './page-hits'
  import { holds, inSight, type Sight, widened } from './sight'
  import { PagesStore, stands } from './store.svelte'
  import { placeOf, trustsHtmlIn } from '../../sharing/src/api'
  import { pageLock } from '../../page-lock/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { pages as pagesState } from './showing.svelte'
  import type { Tab } from '../../documents/src/api'
  import { autoScrollBy } from '../../windows/src/api'
  import { followHref, workspace } from '../../workspace/src/api'

  const { tab, focused }: { tab: Tab; focused: boolean } = $props()
  const store = untrack(() => new PagesStore(tab))
  untrack(() => {
    const file = store.pages.find((one) => one.file)?.file
    if (file) paperAhead(store.paperAt(file, workspace.rootAround(placeOf(tab.note))))
  })
  const PAPER_TOOLS: ReadonlySet<Tool> = new Set<Tool>(['select', 'hand', 'draw', 'erase', 'lasso', 'words'])
  const follows = (_value: unknown) => undefined
  let host = $state<HTMLElement>()
  let glass = $state<HTMLElement>()
  let ground = $state<HTMLElement>()
  let width = $state(0)
  let height = $state(0)
  let penNear = $state(false)
  const pans = $derived(!penNear && !fingerInks(tools.which, hand))
  const room = $derived(store.room)
  const origin = $derived(store.origin)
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
  const sight = $derived(inSight(pages, camera, height))
  let rough = $state.raw<Sight>({ from: 0, to: 0 })
  let inked = $state.raw<readonly Box[]>([])
  const laid = $derived(pages.flatMap((page, at) => (holds(sight, at) || holds(rough, at) ? [{ page, at }] : [])))
  const sheetsOfPaper = $derived(pages.filter(isPaper))
  const STILL = 250
  let still = $state(true)
  let zooms = $state(false)
  let drawnAt = untrack(() => camera.scale)
  $effect(() => {
    if (camera.scale !== drawnAt) zooms = true
    drawnAt = camera.scale
    still = false
    return atRest(STILL, () => {
      still = true
      zooms = false
    })
  })
  const around = $derived(inSight(pages, camera, store.pane.height))
  const roughNext = () => widened(rough, around, pages.length, height ? undefined : 0)
  const widening = eachFrame(() => (rough = roughNext()))
  $effect(() => {
    if (roughNext() !== rough) untrack(() => widening.now())
  })
  const seen = $derived.by(() => {
    const across = width / camera.scale / 2
    const down = height / camera.scale / 2
    return { x: camera.x - across, y: camera.y - down, width: across * 2, height: down * 2 }
  })
  $effect(() => {
    store.measured(width, height)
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
    store.plane.follow()
  })
  const lockState = $derived(tab.kind === 'pdf' ? null : pageLock.state(tab.path))
  $effect(() => {
    store.plane.readOnly = !pageLock.editable(tab.note) || tab.kind === 'pdf'
  })
  const pointing: Pointing = new Pointing({
    store,
    host: () => host,
    paper: () => glass,
    size: () => ({ width, height }),
    sheet: () => [camera.x, camera.y, camera.scale].join(' '),
    scrolls: () => pans,
    strayed: () =>
      glass ? { x: glass.scrollLeft - store.scroller.left, y: glass.scrollTop - store.scroller.top } : STAYS,
    inkBox: () => (writable ? pickedInk : null),
    aspect: () => false,
    hit: hitFor,
    sketch: () => sketched,
    aim: () => null,
    apply,
    menu: menuAt,
    drop: () => {
      letGo(host)
      menu.hide()
    },
  })
  const stage = new Stage(pointing, (element) => {
    width = element.clientWidth
    height = element.clientHeight
  })
  const palette = $derived(stage.palette)
  const gesture = $derived(pointing.gesture)
  const inks = $derived(['draw', 'erase', 'lasso'].includes(gesture?.kind ?? ''))
  const root = $derived(workspace.rootAround(placeOf(tab.note)))
  const backing = $derived(pages.find((one) => one.file)?.file ?? null)
  const backed = $derived(backing === null ? null : store.paperAt(backing, root))
  const paperOf = (page: PageNode) => (page.file === backing ? page.page : undefined)
  let finding = $state.raw<object | null>(null)
  let marking = $state(true)
  let term = $state('')
  let texts = $state.raw<readonly PageText[]>([])
  let unread = $state(false)
  let looking = $state.raw<PageHit | string | null>(null)
  const searching = $derived(finding !== null)
  $effect(() => {
    if (!searching || !backed) return
    paperEdition(backed)
    const leaving = new AbortController()
    const { signal } = leaving
    const read: PageText[] = []
    const shown = eachFrame(() => (texts = read.slice()))
    const start = untrack(() => (turned && paperOf(turned)) ?? 1)
    unread = true
    void textsFrom(backed, start, signal, (number, folded) => {
      read[number - 1] = new PageText(folded)
      shown.now()
    }).then(() => {
      if (signal.aborted) return
      texts = read
      unread = false
    })
    return () => {
      leaving.abort()
      shown.cancel()
    }
  })
  const wanted = $derived(term.trim())
  const found = $derived(
    new PageHits(
      pages.map((page) => ({ page: page.id, count: texts[(paperOf(page) ?? 0) - 1]?.count(wanted) ?? 0 })),
      matches(canvas, term).filter((id) => cards.some((card) => card.id === id)),
    ),
  )
  let front = $state(1)
  const firstFound = $derived(found.before(front - 1) % (found.length || 1))
  const here = $derived(looking && found.indexOf(looking) >= 0 ? looking : found.at(firstFound))
  const early = $derived(unread && found.before(front - 1) === found.before(pages.length))
  const first = $derived(looking || !here || early ? null : JSON.stringify([wanted, here]))
  $effect(() => {
    if (first) untrack(() => here && store.asShown && arrive(here))
  })
  function pickFound(hit: PageHit | string) {
    looking = hit
    arrive(hit)
  }
  function arrive(hit: PageHit | string) {
    if (typeof hit === 'string') {
      const node = canvas.nodes.find((one) => one.id === hit)
      if (!node) return
      store.pick(hit)
      store.show(node)
      return
    }
    const at = pages.findIndex((one) => one.id === hit.page)
    const page = pages[at]
    if (page && !overlaps(page, seen)) store.turnTo(at + 1)
    store.show(null)
    land()
  }
  let drawn: { hit: PageHit; box: Box } | null = null
  function foundAt(hit: PageHit, box: Box) {
    drawn = { hit, box }
    untrack(land)
  }
  function land() {
    if (drawn && drawn.hit === here && store.asShown) store.show(drawn.box)
  }
  function startFinding() {
    if (!finding) front = showing
    finding = {}
  }
  function seek(said: string) {
    if (said === term) return
    const page = typeof here === 'object' && store.seesFound ? here.page : null
    front = page ? pages.findIndex((one) => one.id === page) + 1 : showing
    term = said
    looking = null
    store.show(null)
  }
  function stopFinding() {
    finding = null
    term = ''
    looking = null
    store.show(null)
    host?.focus({ preventScroll: true })
  }
  $effect(() => {
    const [file, at] = [backing, backed]
    if (!file || !at) return
    paperEdition(at)
    const leaveRows = arriving(outlineOf(at), (rows) => {
      if (!sameOutline(store.outline, rows)) store.outline = rows
      store.outlineOf = file
    })
    const leavePath = arriving(paperPathOf(at), (path) => (paperPath = path))
    return () => {
      leaveRows()
      leavePath()
    }
  })
  let paperPath = $state<string | null>(null)
  $effect(() => {
    const path = paperPath
    if (!path) return
    follows(marksFromOutside(path))
    const leave = arriving(loadHighlights(forReader(path)), (sheet) => (store.marks = sheet.highlights))
    return () => {
      leave()
      if (paperPath !== path) store.marks = []
    }
  })
  const papers = new PapersHeld()
  $effect(() => {
    const files = new Set(pages.flatMap((page) => (page.file ? [page.file] : [])))
    papers.keep([...files].map((file) => store.paperAt(file, root)))
  })
  $effect(() => () => papers.release())
  $effect(() => {
    if (focused && store.editing === null) frontTakes(host)
  })
  const STAYS = { x: 0, y: 0 }
  const dragging = $derived.by(() => {
    if (gesture?.kind === 'drag') return { x: gesture.dx, y: gesture.dy }
    return gesture?.kind === 'ink' ? { x: gesture.to.x - gesture.from.x, y: gesture.to.y - gesture.from.y } : STAYS
  })
  const sketched = $derived.by(() => {
    const [{ x, y }, { picked }] = [dragging, store]
    return x || y ? (base: Canvas) => movedBy(base, picked, x, y) : pointing.sketch
  })
  const pickedInk = $derived.by(() => {
    if (pointing.machine.caught) return pickedBox(canvas, store.picked)
    return bounds(store.pickedInk.map(strokeBox))
  })
  const caught = $derived(pickedInk && grown(pickedInk, 12 * unit))
  function printed(point: Point, over: EventTarget | null, node: string | null): 'words' | 'link' | 'slot' | null {
    if (slot && writable && node === null && within(slot, point)) return 'slot'
    if (!(over instanceof Element)) return null
    if (over.closest('.link.live')) return 'link'
    return over.closest('.words.live') ? 'words' : null
  }
  function hitFor(point: Point, _coarse: boolean, over: EventTarget | null): Hit {
    const node = cards.find((one) => within(one, point))?.id ?? null
    const ink = writable && caught && within(caught, point) ? 'inside' : null
    const page = { on: ink ? null : printed(point, over, node), pans: !writable || !pageAt(pages, point) }
    return { ...NOTHING, node, ink, page }
  }
  function apply(effect: Asked, pressed: PointerEvent | null) {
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
        if (pressed) follow(pressed)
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
  function follow(event: PointerEvent) {
    const link = event.target instanceof Element ? event.target.closest<HTMLElement>('.link.live') : null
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
    onscroll()
    if (!pointing.down(event)) return
    if (event.pointerType !== 'mouse' && target instanceof Element && target.closest('.words.live'))
      event.preventDefault()
    if (pointing.gesture?.kind === 'choose') return
    choosing.leave()
    letGo(host)
  }
  const overPicked = $derived.by(() => {
    const box = caught ?? pickedBox(canvas, pickedThings)
    if (!box || gesture || (store.editing !== null && store.editing !== lone?.id) || !writable) return null
    return barOver(camera, { width, height }, store.asWritten(box), lone ? leanOf(lone) : undefined)
  })
  const pickedColour = $derived.by(() => {
    const card = cards.find((one) => store.isPicked(one.id))
    if (card) return card.color ?? null
    const [first] = store.pickedInk
    return !first || first.color === DEFAULT_INK ? null : first.color
  })
  function colourPicked(colour: string | null, during: string) {
    run.colour(store, colour ?? (cards.some((one) => store.isPicked(one.id)) ? null : DEFAULT_INK), during)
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
  const command = (id: string) => () => void pressLoaded(commands).then(({ runRow }) => runRow(id))
  function pagesMenu(point: Point, onBar = false): MenuEntry[] {
    const page = pageAt(pages, point)
    const chosen = chosenIn(host)
    const copy = shortcuts.hint('fixed.copy')
    const duplicate = shortcuts.hint('canvas.duplicate')
    const addAfter = (id: string) => {
      const at = store.addPage(id)
      if (at) store.glideTo(at)
    }
    return sections(
      chosen && [{ label: 'Copy', icon: Copy, hint: copy, run: () => void copyText(chosen) }],
      writable &&
        pickedThings.length > 0 && [
          !(onBar && copiesOnBar(!!lone)) && {
            label: 'Duplicate',
            icon: CopyPlus,
            hint: duplicate,
            run: duplicatePicked,
          },
          !onBar && { label: 'Delete', icon: Trash2, danger: true, run: deletePicked },
        ],
      page && writable && [{ label: 'Add a page after this', icon: FilePlus, run: () => addAfter(page.id) }],
      [
        { label: 'Fit width', icon: MoveHorizontal, run: () => store.fitAgain() },
        { label: 'Fit page', icon: Scan, run: () => store.fitPage() },
        { label: '100%', icon: ZoomIn, run: () => store.zoomTo(1) },
      ],
      [
        { label: 'Export as PDF', icon: Download, run: command('export-pdf') },
        { label: 'Print', icon: Printer, run: command('print') },
      ],
    )
  }
  function showMenu(event: MouseEvent, onBar = false) {
    menu.show('app', event, pagesMenu(pointing.planeAt(event), onBar), { title: 'Pages', near: viewport.touch })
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
  const choosing = new Choosing()
  function choose(point: Point, first?: Grain) {
    if (!host) return
    const { x, y } = pointing.inWindow(point)
    if (first) choosing.press(host, x, y, { first })
    else {
      choosing.to(host, x, y)
      rolling.now()
    }
  }
  const EDGE = 8
  const FASTEST = 16
  const rolling = eachFrame(roll)
  function roll() {
    if (gesture?.kind !== 'choose' || !pointing.arrow) return
    const { x, y } = pointing.screenAt(pointing.arrow)
    const [across, down] = [autoScrollBy(x, width, EDGE, FASTEST), autoScrollBy(y, height, EDGE, FASTEST)]
    const next = { ...camera, y: camera.y + down / camera.scale }
    const { from, to } = inSight(pages, next, height)
    if ((!across && !down) || !pages.slice(from, to).some((page) => page.id === choosing.page)) return
    store.pan(-across, -down)
    choose(pointing.planeAt(pointing.arrow))
  }
  function mousedown(event: MouseEvent) {
    if (!host || gesture?.kind !== 'choose') return
    const { clientX: x, clientY: y, detail, shiftKey: on } = event
    if (detail < 2 && !on && chosenAt(host, x, y)) {
      choosing.leave()
      return
    }
    event.preventDefault()
    host.focus({ preventScroll: true })
    const grain = detail > 2 ? 'line' : detail === 2 ? 'word' : 'caret'
    choosing.press(host, x, y, { first: on ? 'caret' : grain, then: grain, on })
  }
  function mouseup(event: MouseEvent) {
    if (choosing.page) event.preventDefault()
  }
  $effect(() => {
    if (host) return hear(host, { mousedown, mouseup })
  })
  function madePage() {
    const number = store.addPage()
    if (!number) return
    store.glideTo(number)
    tick()
    said.say(`Page ${number}`)
  }
  $effect(() => {
    const element = host
    if (element) return heldGestures(element, (at, by) => store.zoomAt(pointing.screenAt(at), by))
  })
  $effect(() => {
    const { left, top } = room.at
    if (!glass || !ground) return
    ground.style.width = `${room.width}px`
    ground.style.height = `${room.height}px`
    if (!height) return
    const behavior = store.glides && !stillness() ? 'smooth' : 'instant'
    store.glides = false
    if (!stands({ left, top }, scrollOf(glass))) glass.scrollTo({ left, top, behavior })
    store.scroller = behavior === 'smooth' ? { left, top } : scrollOf(glass)
  })
  const scrollOf = ({ scrollLeft: left, scrollTop: top }: HTMLElement) => ({ left, top })
  function onscroll() {
    if (!glass || !height) return
    if (inks) glass.scrollTo({ ...store.scroller, behavior: 'instant' })
    else store.scrolled(glass.scrollLeft, glass.scrollTop)
  }
  function onwheel(event: WheelEvent) {
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    if (!pinching()) store.glideAt(pointing.screenAt(event), ctrlWheelZoom(event), wheelEase(event))
  }
  let pinched: { point: Point; apart: number; scale: number } | null = null
  function between({ touches: [one, other] }: TouchEvent) {
    if (!one || !other) return null
    const [x, y] = [other.clientX - one.clientX, other.clientY - one.clientY]
    return { clientX: one.clientX + x / 2, clientY: one.clientY + y / 2, apart: Math.hypot(x, y) }
  }
  function ontouchstart(event: TouchEvent) {
    const at = between(event)
    pinched = at && !gesture ? { point: pointing.planeAt(at), apart: at.apart, scale: camera.scale } : null
  }
  function ontouchmove(event: TouchEvent) {
    if (event.cancelable && !(gesture?.kind === 'pan' && pointing.scrolled)) event.preventDefault()
    if (!pans) pinched = null
    const at = between(event)
    if (!pinched || !at || gesture || pinching()) return
    store.pinch(pinched.point, pointing.screenAt(at), (pinched.scale * at.apart) / pinched.apart)
  }
  $effect(() => {
    if (glass) return hear(glass, { touchstart: ontouchstart, touchmove: ontouchmove }, { passive: false })
  })
  function onpaste(event: ClipboardEvent) {
    if (!writable || !clips(store, event)) return
    const { at: hand } = pointing
    const at = hand && pageAt(pages, hand) ? hand : { x: camera.x, y: camera.y }
    pasteText(store, event, at)
  }
  const MOVES: readonly (readonly [string, () => void])[] = [
    ['pages.zoom.in', () => store.zoomBy(NOTCH)],
    ['pages.zoom.out', () => store.zoomBy(1 / NOTCH)],
    ['pages.fit', () => store.fitAgain()],
    ['pages.fit.page', () => store.fitPage()],
    ['pages.add', madePage],
  ]
  const TURNS: Readonly<Record<string, number>> = { PageDown: 1, PageUp: -1 }
  function moved(event: KeyboardEvent): boolean {
    const turn = TURNS[event.key]
    const move = turn ? () => store.turnTo(showing + turn) : MOVES.find(([id]) => shortcuts.pressed(id, event))?.[1]
    if (!move) return false
    move()
    return true
  }
  function acted(event: KeyboardEvent): boolean {
    if (shortcuts.pressed('canvas.find', event)) {
      startFinding()
      return true
    }
    const wanted = toolPressed(event)
    if (wanted && PAPER_TOOLS.has(wanted)) {
      tools.pressed(wanted, event)
      return true
    }
    if (moved(event)) return true
    if (shortcuts.pressed('edit.select-all', event)) {
      chooseAllWords()
      return true
    }
    if (undoKeys(store, event)) return true
    if (!pickedThings.length) return false
    if (shortcuts.pressed('canvas.duplicate', event)) {
      duplicatePicked()
      return true
    }
    if (!writable) return false
    if (event.key !== 'Delete' && event.key !== 'Backspace') return nudged(store, event)
    deletePicked()
    return true
  }
  function keyed(event: KeyboardEvent) {
    if (store.editing !== null || typing(event.target)) return
    if (acted(event)) event.preventDefault()
    else if (event.key === 'Escape') {
      store.clearPicked()
      letGo(host)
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
    if (hitFor(point, false, document.elementFromPoint(event.clientX, event.clientY)).page?.on === 'words') return
    if (tools.which !== 'select' && tools.which !== 'hand') return
    const card = tools.which === 'select' && writable ? cards.find((node) => within(node, point)) : undefined
    if (card && run.writeAt(store, card.id, { x: event.clientX, y: event.clientY })) return
    const fitted = store.fitted
    if (fitted && Math.abs(camera.scale - fitted) < fitted * 0.005) store.fitPage()
    else store.fitAgain()
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
  class="pages"
  data-gesture={gesture?.kind}
  data-links={tools.follows ? 'asked' : 'off'}
  bind:this={host}
  tabindex="0"
  role="application"
  aria-roledescription="Pages"
  aria-label="{pages.length} pages"
  {onpointerdown}
  onpointermove={pointing.move}
  onpointerup={pointing.up}
  onpointercancel={pointing.cancel}
  onpointerover={({ pointerType }) => (penNear ||= pointerType === 'pen')}
  onpointerout={({ pointerType, buttons }) => (penNear &&= pointerType !== 'pen' || buttons !== 0)}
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
  use:modifierMark
  style:cursor={!viewport.touch && tools.which === 'lasso' ? 'crosshair' : undefined}
>
  <div
    class="glass"
    bind:this={glass}
    use:scrollbar
    {onscroll}
    style:touch-action={pans ? 'pan-x pan-y' : 'none'}
    style:overflow={inks ? 'hidden' : undefined}
  >
    <div class="room" bind:this={ground}>
      <div class="column" class:zooms style:transform="translate({origin.x}px, {origin.y}px) scale({camera.scale})">
        {#each laid as { page, at } (page.id)}
          <PagesPage
            {page}
            number={at + 1}
            near={holds(sight, at)}
            rough={holds(rough, at)}
            {inked}
            {store}
            {palette}
            {unit}
            note={placeOf(tab.note)}
            {root}
            {seen}
            still={still || gesture?.kind === 'choose'}
            selectable={tools.which === 'select'}
            following={tools.follows}
            term={paperOf(page) ? wanted : ''}
            {marking}
            current={typeof here === 'object' && here.page === page.id ? here : null}
            onfound={foundAt}
            marks={store.marks.filter((mark) => mark.page === paperOf(page))}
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
            canvasPath={placeOf(tab.note)}
            {trusted}
            {root}
            picked={store.isPicked(node.id)}
            paper={onPaper(node, sheetsOfPaper)}
            editing={store.editing === node.id}
            caret={store.caret?.id === node.id ? store.caret : null}
            readOnly={store.readOnly}
            offset={store.isPicked(node.id) ? dragging : STAYS}
            scale={camera.scale}
            {seen}
            ontext={(text: string) => store.write(node.id, text)}
            onsight={stage.show}
            onleave={() => (store.editing = null)}
          >
            {#if lone?.id === node.id && !gesture}<TextGrips {store} node={lone} {unit} />{/if}
          </CanvasNode>
        {/each}

        {#if gesture?.kind === 'pull' && !tapped([gesture.from, gesture.to], camera.scale)}
          <div
            class="pulling"
            style={boxStyle(rectBetween(gesture.from, gesture.to))}
            style:border-width="{unit}px"
          ></div>
        {/if}

        {#if store.plane.hands.length}
          <CanvasHands
            hands={store.plane.hands}
            {unit}
            {palette}
            {camera}
            {width}
            {height}
            ongo={(at: { x: number; y: number }) => store.look({ ...camera, x: at.x, y: at.y })}
          />
        {/if}
      </div>

      <CanvasInk
        ink={sketched(canvas).ink}
        live={pointing.live}
        papers={sheetsOfPaper}
        {camera}
        {width}
        {height}
        {origin}
        picked={store.pickedSet}
        {palette}
        ondrawn={(boxes: readonly Box[]) => (inked = boxes)}
      />
    </div>
  </div>

  <PagesZoom zoom={camera.scale} />

  {#if overPicked}
    <CanvasPicked
      {store}
      text={lone}
      {...overPicked}
      colour={pickedColour}
      oncolour={colourPicked}
      ondelete={deletePicked}
      onmore={(event: MouseEvent) => showMenu(event, true)}
    />
  {/if}

  {#if finding}
    <CanvasFind
      asked={finding}
      {term}
      hits={found}
      picked={looking}
      first={firstFound}
      {unread}
      {marking}
      onmarking={(on: boolean) => (marking = on)}
      onroom={(room: number) => store.underFind(room)}
      onterm={seek}
      onpick={pickFound}
      onclose={stopFinding}
    />
  {/if}

  {#if !lockState && !viewport.softKeys}
    <CanvasBar
      {store}
      places={false}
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
  .pages[data-gesture='choose'] {
    cursor: text;
  }
  .glass {
    position: absolute;
    inset: 0;
    overflow: auto;
    overscroll-behavior: contain;
    overflow-anchor: none;
    will-change: scroll-position;
  }
  .room {
    position: relative;
    overflow: clip;
  }
  .column {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
    height: 100%;
    transform-origin: 0 0;
  }
  .column.zooms {
    will-change: transform;
  }
  .pulling {
    position: absolute;
    border: 1px dashed var(--accent);
    pointer-events: none;
  }
</style>
