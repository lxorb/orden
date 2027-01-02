<script lang="ts">
  import Copy from 'lucide/dist/esm/icons/copy.mjs'
  import LogOut from 'lucide/dist/esm/icons/log-out.mjs'
  import { tick, untrack } from 'svelte'
  import { type Into, searching } from '@orden/contracts'
  import FindBar from './FindBar.svelte'
  import { frontTakes, keyElsewhere, menu, scrollbar } from '../../ui-kit/src/api'
  import { copyText } from '../../ui-controls/src/api'
  import { modes } from '../../modes/src/api'
  import { cannotFind, insideSpace, picturesDrawn, placeBefore } from '../../platform/src/api'
  import { placesIn } from '@orden/scan/search/find'
  import { markChanges } from './changes'
  import { inlineFiles } from './drawn.svelte'
  import { reachKey } from './reach'
  import { paint, rangeOf, wordsOf } from './find'
  import { redrawn } from './redrawn'
  import { type Note, readingHtml, tagAnchor, unreadableHtml } from './render'
  import { carrySizes, type Page, pageOf, showOffset, showSpot, sizesOf, spotIn, TOP } from './spot'
  import { placeOf, trustsHtmlIn } from '../../sharing/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { followHref, MIDDLE, opensLink, workspace, tabAsk } from '../../workspace/src/api'
  import { theme } from '../../theme/src/api'
  import { lineOfHeading, scanHeadings, type Tab } from '../../documents/src/api'
  import { loadEmbed, resolveFile, resolveNote, resolveRelative, type Spot } from '@orden/editor'
  import { blockIds, decodeFragment, decodeTarget, isTabFile, pageFragment, personOf } from '@orden/markdown/links'
  import { peopleIn } from '../../mentions/src/api'
  import { links, pressQueryRow } from '../../link-index/src/api'

  const {
    tab,
    focused,
    head: mountHead,
    was,
  }: {
    tab: Tab
    focused: boolean
    head?: ((host: HTMLElement, tab: Tab) => () => void) | undefined
    was?: string | null
  } = $props()
  const REDRAW = 200
  let scroller = $state<HTMLDivElement>()
  let root = $state<HTMLDivElement>()
  let surface = $state<HTMLElement>()
  let page = $state.raw<Page | null>(null)
  let latest = 0
  let redraw: ReturnType<typeof setTimeout> | undefined
  let undrawn: (() => void) | undefined
  const BASES = '[data-base-code], [data-kind="base"][data-file]'
  let drawn: readonly string[] = []
  let bases: { draw(places: readonly HTMLElement[], text: string, from: Into): void; stop(): void } | undefined
  const past = $derived(was !== undefined)
  function drawBases(surface: HTMLElement, { text, path }: Note, going: readonly ChildNode[]) {
    const places = [...surface.querySelectorAll<HTMLElement>(BASES)].filter(
      (place) => !going.some((one) => one.contains(place)),
    )
    const fill = (into: NonNullable<typeof bases>) => {
      into.draw(places, text, path)
      if (past) for (const one of surface.querySelectorAll(BASES)) one.toggleAttribute('inert', true)
    }
    if (bases) {
      fill(bases)
      return
    }
    if (!places.length) return
    const mine = latest
    const mounting = () => import('../../views/src/api').then((one) => one.baseMounting())
    void mounting().then(({ basesOf }) => {
      if (mine !== latest) return
      bases = basesOf()
      fill(bases)
      page = pageOf(surface, text)
      if (finding) reveal()
    })
  }
  function put(surface: HTMLElement, made: DocumentFragment, source: Note) {
    const { words, going, done } = redrawn(surface, head, drawn, made)
    drawn = words
    drawBases(surface, source, going)
    done()
    placeHead(surface)
  }
  const head = document.createElement('div')
  head.className = 'orden-note-head'
  $effect(() => {
    const shown = untrack(() => tab)
    return mountHead?.(head, shown)
  })
  function placeHead(surface: HTMLElement) {
    const cover = surface.querySelector(':scope > .orden-cover')
    const after = cover ? cover.nextSibling : surface.firstChild
    if (head.parentNode !== surface || head.previousSibling !== cover) placeBefore(surface, head, after)
  }
  const people = $derived(peopleIn(workspace.rootAround(placeOf(tab.note))))
  const reach = $derived(reachKey(tab.drawn, placeOf(tab.note), links))
  async function made(source: Note): Promise<DocumentFragment> {
    const page = document.createElement('template')
    page.innerHTML = await readingHtml(source, theme.current, trustsHtmlIn(tab.note), tagAnchor).catch(
      (error: unknown) => {
        console.error('the note could not be rendered', error)
        return unreadableHtml(source.text)
      },
    )
    return page.content
  }
  async function draw() {
    const mine = ++latest
    const own = tab
    const source = untrack((): Note => ({ text: own.doc, path: placeOf(own.note) }))
    const [next, old] = await Promise.all([made(source), was ? made({ ...source, text: was }) : null])
    if (mine !== latest || !surface) return
    if (old) markChanges(old, next)
    const kept = page && scroller ? (held ?? spotIn(scroller, page)) : untrack(() => workspace.placeOf(own)?.top)
    const sizes = sizesOf(surface)
    put(surface, next, source)
    carrySizes(surface, sizes)
    const { element } = (page = pageOf(surface, source.text))
    hold(kept ?? TOP)
    requestAnimationFrame(() => {
      if (mine !== latest) return
      keep()
      undrawn?.()
      undrawn = inlineFiles(element, workspace.rootAround(placeOf(own.note)))
      if (finding) reveal()
    })
  }
  $effect(() => {
    const reasons = [
      was,
      tab.note.revision,
      theme.current,
      trustsHtmlIn(tab.note),
      reach,
      people,
      links.locksSeen(),
      picturesDrawn(),
    ]
    if (!reasons.length) return
    if (!latest) {
      void draw()
      return
    }
    clearTimeout(redraw)
    redraw = setTimeout(() => void draw(), REDRAW)
    return () => clearTimeout(redraw)
  })
  const style = $derived(`--measure: ${modes.width}rem; --leading-content: ${modes.lineHeight}`)
  const direction = $derived(modes.rtl ? 'rtl' : 'ltr')
  function show(offset: number) {
    held = null
    if (scroller && page) showOffset(scroller, page, offset)
  }
  let held: Spot | null = null
  let heldAt = 0
  function keep() {
    if (!held || !scroller || !page) return
    showSpot(scroller, page, held)
    heldAt = scroller.scrollTop
  }
  function hold(spot: Spot) {
    held = spot
    keep()
  }
  $effect(() => {
    if (!surface) return
    const sizes = new ResizeObserver(keep)
    sizes.observe(surface)
    return () => sizes.disconnect()
  })
  let scheduled = 0
  function moved() {
    if (held && scroller && Math.abs(scroller.scrollTop - heldAt) > 1) held = null
    if (scheduled) return
    scheduled = requestAnimationFrame(() => {
      scheduled = 0
      const doc = tab.note.live?.text
      if (!scroller || !page || !doc) return
      const was = workspace.placeOf(tab)
      workspace.seen(tab, { caret: 0, folds: [], ...was, doc, top: held ?? spotIn(scroller, page) })
    })
  }
  $effect(() => () => {
    cancelAnimationFrame(scheduled)
    latest++
    undrawn?.()
    undrawn = undefined
    bases?.stop()
  })
  $effect(() => {
    if (focused) frontTakes(scroller)
  })
  function follow(event: MouseEvent) {
    if (!opensLink(event)) return
    const middle = event.button === MIDDLE
    const at = event.target as Element | null
    const card = at?.closest<HTMLElement>('.embed-web')
    if (!middle && ((card && loadEmbed(card)) || pressQueryRow(at))) {
      event.preventDefault()
      return
    }
    const anchor = at?.closest('a')
    const tag = anchor?.matches('.tag') ? anchor.getAttribute('data-tag') : null
    const href = anchor?.getAttribute('href')
    const person = href ? personOf(href) : null
    if (anchor && person) {
      event.preventDefault()
      if (!middle) people?.show(person, anchor)
      return
    }
    if (!anchor || (tag === null && !href)) return
    event.preventDefault()
    if (tag !== null || !href) {
      if (tag && !middle) searching()?.show(`tag:${tag}`)
      return
    }
    if (/^[a-z][a-z\d+.-]*:/i.test(href) || href.startsWith('//')) {
      followHref(href, event)
      return
    }
    const hash = href.indexOf('#')
    const target = decodeTarget(hash === -1 ? href : href.slice(0, hash))
    const fragment = hash === -1 ? '' : href.slice(hash + 1)
    if (!target) {
      if (fragment && !middle) jump(fragment)
      return
    }
    const ask = tabAsk(event)
    const from = placeOf(tab.note)
    const index = links.index(from)
    const wiki = anchor.classList.contains('wikilink')
    const file = isTabFile(target)
    const found = file || wiki ? null : (resolveRelative(index, target) ?? resolveNote(index, target))
    const note = wiki && !file ? target : (found?.path ?? null)
    const path = note ?? (wiki ? target : resolveFile(index, target, 'markdown'))
    if (path === null && typeof from !== 'object') {
      cannotFind()
      return
    }
    if (past && fragment && path && insideSpace(workspace.rootAround(from) ?? '', path) === from) {
      if (!middle) jump(fragment)
      return
    }
    const said = fragment ? decodeFragment(fragment) : null
    const block = note !== null && said?.startsWith('^') ? said.slice(1) : null
    void workspace.followLink(
      {
        path,
        target,
        heading: note !== null && block === null ? said : null,
        block,
        page: file ? pageFragment(said) : null,
      },
      ask,
      from,
    )
  }
  $effect(() => {
    const asked = workspace.goto
    if (!asked || !page || workspace.active?.id !== tab.id || tab.path !== asked.path) return
    workspace.goto = null
    void tick().then(() => requestAnimationFrame(() => land(asked.line)))
  })
  function land(line: number) {
    const named = page && blockIds(page.text).find((one) => one.line === line)
    if (named) jump(`^${named.id}`)
    else showLine(line)
  }
  function showLine(line: number) {
    if (page) show(page.starts[line] ?? page.text.length)
  }
  function jump(fragment: string) {
    if (!page) return
    const said = decodeFragment(fragment)
    const found = page.element.querySelector(`[id="${CSS.escape(said)}"]`)
    if (found) {
      const block = said.startsWith('^') ? found.closest('p, li, blockquote') : null
      held = null
      ;(block ?? found).scrollIntoView({ block: 'start' })
      return
    }
    const line = said.startsWith('^')
      ? blockIds(page.text).find((one) => one.id === said.slice(1))?.line
      : lineOfHeading(scanHeadings(page.text), said)
    if (line !== undefined && line !== null) showLine(line)
  }
  const leave = () => ({
    label: 'Leave reading',
    icon: LogOut,
    hint: shortcuts.hint('app.reading'),
    run: () => workspace.toggleReading(tab.id),
  })
  function showMenu(event: MouseEvent) {
    const chosen = getSelection()?.toString() ?? ''
    menu.show(
      { note: tab.note },
      event,
      [
        {
          label: 'Copy',
          icon: Copy,
          hint: shortcuts.hint('fixed.copy'),
          disabled: !chosen,
          run: () => void copyText(chosen),
        },
        ...(past ? [] : [leave()]),
      ],
      { near: true },
    )
  }
  const painter = {}
  let finding = $state.raw<object | null>(null)
  let query = $state('')
  let current = $state(0)
  const words = $derived(finding && page ? wordsOf(page.element) : { text: '', pieces: [] })
  const found = $derived(placesIn(words, query))
  function step(by: number) {
    if (!found.length) return
    current = (current + by + found.length) % found.length
    reveal()
  }
  let painting = 0
  function reveal() {
    cancelAnimationFrame(painting)
    painting = requestAnimationFrame(repaint)
  }
  function repaint() {
    const ranges = found.flatMap((place) => rangeOf(words, place) ?? [])
    if (current >= ranges.length) current = 0
    const here = ranges[current]
    paint(painter, 'orden-find', ranges)
    paint(painter, 'orden-find-here', here ? [here] : [])
    const box = scroller
    if (!here || !box) return
    const top = here.getBoundingClientRect().top - box.getBoundingClientRect().top
    held = null
    box.scrollTop += top - box.clientHeight / 2
  }
  function typed(what: string) {
    query = what
    current = 0
    reveal()
  }
  function unpaint() {
    cancelAnimationFrame(painting)
    paint(painter, 'orden-find', [])
    paint(painter, 'orden-find-here', [])
  }
  function closeFind() {
    finding = null
    query = ''
    unpaint()
    scroller?.focus({ preventScroll: true })
  }
  $effect(() => unpaint)
  function onKeydown(event: KeyboardEvent) {
    if (!focused || event.defaultPrevented || keyElsewhere(event, root)) return
    if (shortcuts.pressed('edit.find', event)) {
      event.preventDefault()
      finding = {}
    } else if (finding && event.key === 'Escape') {
      event.preventDefault()
      closeFind()
    } else if (finding && shortcuts.pressed('edit.find-next', event)) {
      event.preventDefault()
      step(1)
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

<div class="read" {style} bind:this={root}>
  {#if finding}
    <FindBar
      asked={finding}
      {query}
      count={found.length}
      {current}
      onstep={step}
      onkeyboard={reveal}
      onclose={closeFind}
      onquery={typed}
    />
  {/if}

  <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events, a11y_no_noninteractive_tabindex -->
  <div
    class="scroller"
    class:orden-host={!past}
    tabindex={past ? 0 : -1}
    data-entry
    use:scrollbar={tab.id}
    bind:this={scroller}
    onscroll={moved}
    onclick={follow}
    onauxclick={follow}
    oncontextmenu={showMenu}
  >
    <article
      id={focused ? 'write' : undefined}
      class="page orden-write"
      dir={direction}
      aria-label={tab.shown}
      bind:this={surface}
    ></article>
  </div>
</div>

<style>
  .read {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .scroller {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    container: reading / inline-size;
  }
  .page {
    animation: settle var(--dur-base) var(--ease-out);
  }
  :global(.orden-write.page > *) {
    content-visibility: auto;
    contain-intrinsic-size: auto 110px;
  }
  :global(#write.page > :is(ul, ol) > li:first-child) {
    margin-top: 0;
  }
  :global(#write.page > :is(ul, ol) > li:last-child) {
    margin-bottom: 0;
  }
  @keyframes settle {
    from {
      opacity: 0;
    }
  }
</style>
