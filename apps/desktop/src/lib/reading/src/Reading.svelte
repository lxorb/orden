<script lang="ts">
  import Copy from 'lucide/dist/esm/icons/copy.mjs'
  import LogOut from 'lucide/dist/esm/icons/log-out.mjs'
  import { tick, untrack } from 'svelte'
  import { searching } from '@orden/contracts'
  import FindBar from './FindBar.svelte'
  import { keyElsewhere, menu, scrollbar } from '../../ui-kit/src/api'
  import { modes } from '../../modes/src/api'
  import { picturesDrawn } from '../../platform/src/api'
  import { placesIn } from '@orden/scan/search/find'
  import { inlineFiles } from './drawn'
  import { reachKey } from './reach'
  import { paint, rangeOf, wordsOf } from './find'
  import { readingHtml, tagAnchor, unreadableHtml } from './render'
  import { carrySizes, offsetIn, type Page, pageOf, showOffset, showSpot, sizesOf, spotIn } from './spot'
  import { trustsHtmlIn } from '../../sharing/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { followHref, MIDDLE, opensLink, workspace, tabAsk } from '../../workspace/src/api'
  import { theme } from '../../theme/src/api'
  import type { Tab } from '../../documents/src/api'
  import { loadEmbed, resolveFile, resolveNote, resolveRelative, type Spot } from '@orden/editor'
  import { blockIds, decodeFragment, decodeTarget, isTabFile, pageFragment } from '@orden/markdown/links'
  import { links, pressQueryRow } from '../../link-index/src/api'

  const {
    tab,
    focused,
    head: mountHead,
  }: { tab: Tab; focused: boolean; head?: (host: HTMLElement, tab: Tab) => () => void } = $props()
  const REDRAW = 200
  let scroller = $state<HTMLDivElement>()
  let root = $state<HTMLDivElement>()
  let surface = $state<HTMLElement>()
  let html = $state('')
  let page = $state.raw<Page | null>(null)
  let latest = 0
  let redraw: ReturnType<typeof setTimeout> | undefined
  let drawn = false
  let undrawn: (() => void) | undefined
  function basesIn(surface: HTMLElement, from: string | null): () => void {
    if (!surface.querySelector('[data-base-code], .embed-file[data-kind="base"]')) return () => undefined
    let stop: (() => void) | null = null
    let stopped = false
    void import('../../views/src/api')
      .then((one) => one.baseMounting())
      .then(({ mountBases }) => {
        if (stopped) return
        stop = mountBases(surface, from, tab.note.shared !== null)
        if (page) page = pageOf(surface, page.text)
        if (finding) reveal()
      })
    return () => {
      stopped = true
      stop?.()
    }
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
    if (head.parentNode !== surface || head.previousSibling !== cover) surface.insertBefore(head, after)
  }
  const reach = $derived(reachKey(tab.drawn, tab.path, links))
  async function draw() {
    const mine = ++latest
    const source = untrack(() => ({ text: tab.doc, path: tab.path }))
    const next = await readingHtml(source, theme.current, trustsHtmlIn(tab.note), tagAnchor).catch((error: unknown) => {
      console.error('the note could not be rendered', error)
      return unreadableHtml(source.text)
    })
    if (mine !== latest) return
    const kept = page && scroller ? (held ?? spotIn(scroller, page)) : tab.spot
    const sizes = surface ? sizesOf(surface) : []
    html = next
    await tick()
    if (!surface) return
    carrySizes(surface, sizes)
    placeHead(surface)
    const { element } = (page = pageOf(surface, source.text))
    const place = () => {
      if (kept) hold(kept)
      else show(tab.anchor ?? 0)
    }
    place()
    requestAnimationFrame(() => {
      if (mine !== latest) return
      place()
      undrawn?.()
      const stops = [inlineFiles(element, workspace.rootHolding(tab.path)), basesIn(element, tab.path)]
      undrawn = () => {
        for (const stop of stops) stop()
      }
      if (finding) reveal()
    })
  }
  $effect(() => {
    const reasons = [
      tab.note.revision,
      theme.current,
      trustsHtmlIn(tab.note),
      reach,
      links.locksSeen(),
      picturesDrawn(),
    ]
    if (!reasons.length) return
    if (!drawn) {
      drawn = true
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
      if (!scroller || !page) return
      tab.spot = spotIn(scroller, page)
      workspace.notePlace(tab.id, scroller.scrollTop, offsetIn(scroller, page))
    })
  }
  $effect(() => () => {
    cancelAnimationFrame(scheduled)
    latest++
    undrawn?.()
    undrawn = undefined
  })
  $effect(() => {
    if (focused) scroller?.focus({ preventScroll: true })
  })
  function follow(event: MouseEvent) {
    if (!opensLink(event)) return
    const middle = event.button === MIDDLE
    const card = middle ? null : (event.target as Element | null)?.closest('.embed-web')
    if (card instanceof HTMLElement && loadEmbed(card)) {
      event.preventDefault()
      return
    }
    if (!middle && pressQueryRow(event.target)) {
      event.preventDefault()
      return
    }
    const tag = (event.target as Element | null)?.closest('a.tag[data-tag]')
    if (tag) {
      event.preventDefault()
      const name = tag.getAttribute('data-tag')
      if (name && !middle) searching()?.show(`tag:${name}`)
      return
    }
    const anchor = (event.target as Element | null)?.closest('a')
    const href = anchor?.getAttribute('href')
    if (!anchor || !href) return
    event.preventDefault()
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
    const index = links.index(tab.path)
    const wiki = anchor.classList.contains('wikilink')
    const file = isTabFile(target)
    const found = file || wiki ? null : (resolveRelative(index, target) ?? resolveNote(index, target))
    const note = wiki && !file ? target : (found?.path ?? null)
    const path = note ?? (wiki ? target : resolveFile(index, target, 'markdown'))
    if (path === null) return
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
      tab.path,
    )
  }
  $effect(() => {
    const asked = workspace.goto
    if (!asked || !html || workspace.active?.id !== tab.id || tab.path !== asked.path) return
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
      ;(block ?? found).scrollIntoView({ block: 'start' })
      return
    }
    const line = said.startsWith('^') ? blockIds(page.text).find((one) => one.id === said.slice(1))?.line : undefined
    if (line !== undefined) showLine(line)
  }
  function showMenu(event: MouseEvent) {
    menu.show(
      event,
      [
        {
          label: 'Copy',
          icon: Copy,
          hint: shortcuts.hint('fixed.copy'),
          disabled: (getSelection()?.toString() ?? '') === '',
          run: () => void navigator.clipboard.writeText(getSelection()?.toString() ?? ''),
        },
        {
          label: 'Leave reading',
          icon: LogOut,
          hint: shortcuts.hint('app.reading'),
          run: () => workspace.toggleReading(tab.id),
        },
      ],
      { near: true },
    )
  }
  const painter = {}
  let finding = $state(false)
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
    painting = requestAnimationFrame(() => {
      painting = 0
      repaint()
    })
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
    box.scrollTop += top - box.clientHeight / 2
  }
  function typed(what: string) {
    query = what
    current = 0
    reveal()
  }
  function unpaint() {
    cancelAnimationFrame(painting)
    painting = 0
    paint(painter, 'orden-find', [])
    paint(painter, 'orden-find-here', [])
  }
  function closeFind() {
    finding = false
    query = ''
    unpaint()
    scroller?.focus({ preventScroll: true })
  }
  $effect(() => unpaint)
  function onKeydown(event: KeyboardEvent) {
    if (!focused || event.defaultPrevented || keyElsewhere(event, root)) return
    if (shortcuts.pressed('edit.find', event)) {
      event.preventDefault()
      finding = true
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
    <FindBar {query} count={found.length} {current} onstep={step} onclose={closeFind} onquery={typed} />
  {/if}

  <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
  <div
    class="scroller orden-host"
    tabindex="-1"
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
    >
      <!-- eslint-disable-next-line svelte/no-at-html-tags -- the note's own words, rendered by the same renderer the export uses -->
      {@html html}
    </article>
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
  :global(.page > *) {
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
