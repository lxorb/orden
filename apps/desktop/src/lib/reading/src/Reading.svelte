<script lang="ts">
  import Copy from 'lucide/dist/esm/icons/copy.mjs'
  import LogOut from 'lucide/dist/esm/icons/log-out.mjs'
  import { tick, untrack } from 'svelte'
  import { searching } from '@orden/contracts'
  import FindBar from './FindBar.svelte'
  import { keyElsewhere, menu, scrollbar } from '../../ui-kit/src/api'
  import { modes } from '../../modes/src/api'
  import { picturesDrawn } from '../../platform/src/api'
  import { placesIn, type Words } from '@orden/scan/search/find'
  import { inlineFiles } from './drawn'
  import { reachKey } from './reach'
  import { paint, rangeOf, wordsOf } from './find'
  import { headingOffsets, positionOf, type Section, sectionAt } from './places'
  import { readingHtml, tagAnchor, unreadableHtml } from './render'
  import { carrySizes, showSpot, sizesOf, spotIn } from './spot'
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
  let latest = 0
  let redraw: ReturnType<typeof setTimeout> | undefined
  let drawn = false
  let undrawn: (() => void) | undefined
  function basesIn(page: HTMLElement, from: string | null): () => void {
    if (!page.querySelector('[data-base-code], .embed-file[data-kind="base"]')) return () => undefined
    let stop: (() => void) | null = null
    let stopped = false
    void import('../../views/src/api')
      .then((one) => one.baseMounting())
      .then(({ mountBases }) => {
        if (stopped) return
        stop = mountBases(
          page,
          from,
          untrack(() => tab.note.shared !== null),
        )
        changed()
        if (untrack(() => finding)) reveal()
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
  function placeHead(page: HTMLElement) {
    const cover = page.querySelector(':scope > .orden-cover')
    const after = cover ? cover.nextSibling : page.firstChild
    if (head.parentNode !== page || head.previousSibling !== (cover ?? null)) page.insertBefore(head, after)
  }
  const reach = $derived(reachKey(tab.doc, tab.path, links))
  const note = () =>
    untrack(() => {
      tab.note.flush()
      return { text: tab.doc, path: tab.path }
    })
  async function draw() {
    const mine = ++latest
    const source = note()
    const next = await readingHtml(source, theme.current, trustsHtmlIn(tab.note), tagAnchor).catch((error: unknown) => {
      console.error('the note could not be rendered', error)
      return unreadableHtml(source.text)
    })
    if (mine !== latest) return
    const kept = html !== '' && scroller && surface ? (held ?? spotIn(scroller, surface)) : untrack(() => tab.spot)
    const sizes = surface ? sizesOf(surface) : []
    html = next
    await tick()
    if (surface) {
      carrySizes(surface, sizes)
      placeHead(surface)
    }
    changed()
    const place = () => {
      if (kept) hold(kept)
      else show(untrack(() => tab.anchor) ?? 0)
    }
    place()
    requestAnimationFrame(() => {
      if (mine !== latest) return
      place()
      undrawn?.()
      const papers = surface
        ? inlineFiles(
            surface,
            untrack(() => workspace.rootHolding(tab.path)),
          )
        : undefined
      const bases = surface
        ? basesIn(
            surface,
            untrack(() => tab.path),
          )
        : undefined
      undrawn = () => {
        papers?.()
        bases?.()
      }
      if (untrack(() => finding)) reveal()
    })
  }
  $effect(() => {
    const reasons = [
      tab.note.revision,
      theme.current,
      trustsHtmlIn(tab.note),
      reach,
      links.locksSeen(),
      modes.hardBreaks,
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
  function headings(): { elements: HTMLElement[]; offsets: number[] } {
    const page = surface
    const offsets = page ? headingOffsets(tab.doc) : []
    if (!page) return { elements: [], offsets: [] }
    const elements = [...page.children].filter(
      (child): child is HTMLElement => child instanceof HTMLElement && /^H[1-6]$/.test(child.tagName) && !!child.id,
    )
    return elements.length === offsets.length ? { elements, offsets } : { elements: [], offsets: [] }
  }
  function spanOf(
    box: HTMLElement,
    page: HTMLElement,
    elements: readonly HTMLElement[],
    index: number,
  ): { from: number; to: number } {
    const base = box.getBoundingClientRect().top - box.scrollTop
    const at = (element: Element) => element.getBoundingClientRect().top - base
    const target = elements[index]
    const next = elements[index + 1]
    const last = page.lastElementChild
    const end = last ? last.getBoundingClientRect().bottom - base : box.scrollHeight
    return { from: target ? at(target) : 0, to: next ? at(next) : end }
  }
  function show(position: number) {
    const box = scroller
    const page = surface
    const { elements, offsets } = headings()
    if (!box) return
    if (position <= 0) {
      box.scrollTop = 0
      return
    }
    const { index, fraction } = sectionAt(position, offsets, tab.doc.length)
    const target = elements[index]
    if (target && !fraction) {
      target.scrollIntoView({ block: 'start' })
      return
    }
    if (!page) {
      box.scrollTop = 0
      return
    }
    const { from, to } = spanOf(box, page, elements, index)
    box.scrollTop = Math.max(0, Math.min(from + (to - from) * fraction, box.scrollHeight - box.clientHeight))
  }
  function placeNow(): { section: Section; offsets: number[] } {
    const box = scroller
    const page = surface
    const { elements, offsets } = headings()
    if (!box || !page) return { section: { index: -1, fraction: 0 }, offsets }
    const edge = box.getBoundingClientRect().top + 1
    let index = -1
    let past = elements.length
    while (past - index > 1) {
      const middle = (index + past) >> 1
      const top = elements[middle]?.getBoundingClientRect().top ?? Infinity
      if (top <= edge) index = middle
      else past = middle
    }
    const { from, to } = spanOf(box, page, elements, index)
    const span = to - from
    const fraction = span > 0 ? Math.min(1, Math.max(0, (box.scrollTop - from) / span)) : 0
    return { section: { index, fraction }, offsets }
  }
  let held: Spot | null = null
  let heldAt = 0
  function keep() {
    if (!held || !scroller || !surface) return
    showSpot(scroller, surface, held)
    heldAt = scroller.scrollTop
  }
  function hold(spot: Spot) {
    held = spot
    keep()
  }
  $effect(() => {
    const page = surface
    if (!page) return
    const sizes = new ResizeObserver(keep)
    sizes.observe(page)
    return () => sizes.disconnect()
  })
  let scheduled = 0
  function moved() {
    if (held && scroller && Math.abs(scroller.scrollTop - heldAt) > 1) held = null
    if (scheduled) return
    scheduled = requestAnimationFrame(() => {
      scheduled = 0
      const box = scroller
      if (!box) return
      const { section, offsets } = placeNow()
      if (surface) tab.spot = spotIn(box, surface)
      workspace.notePlace(tab.id, box.scrollTop, positionOf(section, offsets, tab.doc.length))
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
    const target = written(hash === -1 ? href : href.slice(0, hash))
    const fragment = hash === -1 ? '' : href.slice(hash + 1)
    if (!target) {
      if (fragment && !middle) jump(fragment)
      return
    }
    const ask = tabAsk(event)
    const index = links.index(tab.path)
    const wiki = anchor.classList.contains('wikilink')
    if (isTabFile(target)) {
      const file = wiki ? target : resolveFile(index, target, 'markdown')
      if (file === null) return
      void workspace.followLink(
        {
          path: file,
          target,
          heading: null,
          block: null,
          page: pageFragment(fragment ? decodeFragment(fragment) : null),
        },
        ask,
        tab.path,
      )
      return
    }
    const note = wiki ? { path: target } : (resolveRelative(index, target) ?? resolveNote(index, target))
    const file = note ? null : resolveFile(index, target, 'markdown')
    const path = note?.path ?? file
    if (path === null) return
    const said = fragment && file === null ? decodeFragment(fragment) : null
    const block = said?.startsWith('^') ? said.slice(1) : null
    void workspace.followLink(
      {
        path,
        target,
        heading: block === null ? said : null,
        block,
        page: null,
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
    const named = blockIds(tab.doc).find((one) => one.line === line)
    if (named) jump(`^${named.id}`)
    else show(offsetOf(line))
  }
  const offsetOf = (line: number) => tab.doc.split('\n').slice(0, line).join('\n').length + (line ? 1 : 0)
  const written = (target: string): string => decodeTarget(target)
  function jump(fragment: string) {
    const page = surface
    if (!page) return
    const said = decodeFragment(fragment)
    const found = page.querySelector(`[id="${CSS.escape(said)}"]`)
    if (found) {
      const block = said.startsWith('^') ? found.closest('p, li, blockquote') : null
      ;(block ?? found).scrollIntoView({ block: 'start' })
      return
    }
    if (!said.startsWith('^')) return
    const line = blockIds(tab.doc).find((one) => one.id === said.slice(1))?.line
    if (line !== undefined) show(offsetOf(line))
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
  let words: Words | null = null
  let drawnPage = $state(0)
  function changed() {
    words = null
    drawnPage++
  }
  function wording(): Words {
    const page = surface
    if (!words && page) words = wordsOf(page)
    return words ?? { text: '', pieces: [] }
  }
  const found = $derived.by(() => {
    if (!finding || !query || !drawnPage) return []
    return placesIn(wording(), query)
  })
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
    const words = wording()
    const ranges = found.flatMap((offset) => rangeOf(words, offset, query.length) ?? [])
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
  function openFind() {
    finding = true
  }
  function closeFind() {
    finding = false
    query = ''
    cancelAnimationFrame(painting)
    painting = 0
    paint(painter, 'orden-find', [])
    paint(painter, 'orden-find-here', [])
    scroller?.focus({ preventScroll: true })
  }
  $effect(() => () => {
    cancelAnimationFrame(painting)
    paint(painter, 'orden-find', [])
    paint(painter, 'orden-find-here', [])
  })
  function onKeydown(event: KeyboardEvent) {
    if (!focused || event.defaultPrevented || keyElsewhere(event, root)) return
    if (shortcuts.pressed('edit.find', event)) {
      event.preventDefault()
      openFind()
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
