<script module lang="ts">
  const editorMenu = onceLoaded(() => import('../../editor-menu/src/api'))
</script>

<script lang="ts">
  import { commandRowsLoaded, type Into, onceLoaded, pressLoaded } from '@orden/contracts'
  import { onDestroy, type Snippet } from 'svelte'
  import {
    createEditor,
    type EditorView,
    embedClicks,
    keepAnchors,
    remeasure,
    setReadOnlyMode,
    SharedDoc,
  } from '@orden/editor'
  import { type OnSight, sight } from '@orden/editor/sight'
  import { oneEdit } from '@orden/markdown/edits'
  import type { CanvasNode } from '@orden/markdown/canvas'
  import {
    cardHtml,
    growsWithWords,
    fileShown,
    fileSource,
    fileUrl,
    keptByAccount,
    leanOf,
    pageOfFile,
    shownColour,
    type Box,
    isLineShape,
    shapeLine,
    shapePath,
  } from '../../plane/src/api'
  import { account } from '../../accounts/src/api'
  import { Mascot } from '../../mascot/src/api'
  import CanvasPdf from './CanvasPdf.svelte'
  import { pickedLink } from '../../link-format/src/api'
  import { links } from '../../link-index/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { hear, overlays, together } from '../../ui-kit/src/api'
  import { loadedFor } from '../../platform/src/api'
  import { followHref, followNoteFrom } from '../../workspace/src/api'
  import { linksFrom } from './card-links'
  import { views } from '../../panes/src/api'

  const {
    node,
    canvasPath,
    trusted,
    root,
    picked,
    dimmed = false,
    paper = false,
    editing,
    caret = null,
    readOnly = false,
    offset,
    scale = 1,
    seen = null,
    ontext,
    onsight,
    onleave,
    onplaying,
    children,
  }: {
    node: CanvasNode
    canvasPath: Into
    trusted: boolean
    root: string | null
    picked: boolean
    dimmed?: boolean
    paper?: boolean
    editing: boolean
    caret?: { x: number; y: number } | null
    readOnly?: boolean
    offset: { x: number; y: number }
    scale?: number
    seen?: Box | null
    ontext?: (text: string) => void
    onsight?: OnSight
    onleave?: () => void
    onplaying?: (on: boolean) => void
    children?: Snippet
  } = $props()
  const DASH = 6
  const GAP = 5
  const FRAME_ROUND = 12
  const colour = $derived(shownColour(node.color))
  const read = loadedFor(
    () => (node.type === 'file' && fileShown(node.file) === 'words' ? `${node.file}\n${node.subpath ?? ''}` : null),
    () => {
      links.locksSeen()
      return node.type === 'file' ? fileSource(node.file, canvasPath, node.subpath) : Promise.resolve(null)
    },
  )
  const source = $derived(read.now?.value)
  const words = $derived(node.type === 'text' ? node.text : node.type === 'shape' ? (node.text ?? '') : source?.text)
  const markup = $derived(trusted && !(node.type === 'file' && source?.escapeHtml !== false))
  const drawnFrom = $derived(node.type === 'file' ? (source?.path ?? canvasPath) : canvasPath)
  const bare = $derived(node.type === 'text' && node.bare === true)
  const html = $derived(words ? cardHtml(words, drawnFrom, markup, bare) : '')
  const drawing = $derived.by(() => {
    if (node.type !== 'shape') return null
    const points = shapePath(node).map((one) => ({ x: one.x - node.x, y: one.y - node.y }))
    const d = `M ${points.map((one) => `${one.x} ${one.y}`).join(' L ')}`
    const open = isLineShape(node.shape)
    return { d: open ? d : `${d} Z`, open, points }
  })
  const HEAD = 11
  const head = $derived.by(() => {
    if (node.type !== 'shape' || node.shape !== 'arrow') return null
    const ends = shapeLine(node)
    const from = { x: ends.from.x - node.x, y: ends.from.y - node.y }
    const to = { x: ends.to.x - node.x, y: ends.to.y - node.y }
    const dx = to.x - from.x
    const dy = to.y - from.y
    const away = Math.hypot(dx, dy) || 1
    return {
      x: to.x,
      y: to.y,
      angle: (Math.atan2(dy, dx) * 180) / Math.PI,
      size: Math.min(HEAD, away / 3),
    }
  })
  let broken = $state(false)
  let instead = $state<string | null>(null)
  $effect(() => {
    if (node.type === 'file' && node.file) {
      broken = false
      instead = null
    }
  })
  function unloaded(file: string) {
    const elsewhere = instead ? null : keptByAccount(file, !!account.me)
    if (elsewhere) instead = elsewhere
    else broken = true
  }
  const host = $derived.by(() => {
    if (node.type !== 'link') return ''
    try {
      return new URL(node.url).hostname.replace(/^www\./, '')
    } catch {
      return node.url
    }
  })
  let editor: EditorView | undefined
  function edit(host: HTMLElement, said = '') {
    const live = new SharedDoc(said)
    live.onChange = () => ontext?.(live.roomWords.toString())
    const view = createEditor({
      parent: host,
      shared: live,
      onCard: true,
      more: sight((...seen) => onsight?.(...seen)),
      notes: links.index(canvasPath),
      writeLink: pickedLink,
      trustedMarkup: trusted,
      ...(typeof canvasPath === 'string' ? { place: canvasPath } : {}),
      openNote: followNoteFrom(canvasPath),
      openLink: followHref,
      shortcuts: shortcuts.forEditor,
      selection: 'end',
      onSelection: (one: EditorView) => views.moved(one, growsWithWords(node)),
    })
    editor = view
    if (readOnly) setReadOnlyMode(view, true)
    const menu = (event: MouseEvent) => {
      event.preventDefault()
      event.stopPropagation()
      const on = canvasPath
      void Promise.all([pressLoaded(editorMenu), commandRowsLoaded()]).then(([{ showEditorMenu }]) =>
        showEditorMenu(event, view, on),
      )
    }
    const focused = () => views.hold(view)
    const blurred = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Node && host.contains(event.relatedTarget)) return
      queueMicrotask(() => {
        if (!view.hasFocus) views.release(view)
      })
    }
    const pressed = (event: PointerEvent) => {
      if (event.button === 2) event.stopPropagation()
    }
    const unheard = hear(host, { contextmenu: menu, pointerdown: pressed, focusin: focused, focusout: blurred })
    const clicked = caret ? view.posAtCoords(caret) : null
    view.dispatch(clicked === null ? { scrollIntoView: true } : { selection: { anchor: clicked } })
    view.focus()
    views.hold(view)
    return {
      update: (now = '') => {
        const change = oneEdit(live.roomWords.toString(), now)
        if (change) live.arrived([change])
      },
      destroy: () => {
        unheard()
        views.release(view)
        view.destroy()
        if (editor === view) editor = undefined
      },
    }
  }
  let sounds: readonly EventTarget[] = []
  onDestroy(() => {
    if (editor) views.release(editor)
    editor?.destroy()
    editor = undefined
    if (sounds.length) onplaying?.(false)
  })
  function pressable(host: HTMLElement, from: Into) {
    const held = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      const card = target.closest('.embed-web')
      if (card instanceof HTMLElement && card.dataset.loaded === undefined) {
        event.stopPropagation()
      }
    }
    const stays = (event: DragEvent) => event.preventDefault()
    linksFrom(host, from)
    keepAnchors(host, 'a[href]:not(.embed-play)')
    return {
      update: (now: Into) => linksFrom(host, now),
      destroy: together(hear(host, { pointerdown: held, dragstart: stays }), embedClicks(host)),
    }
  }
  function sounding(event: Event) {
    const one = event.target
    if (!one) return
    const others = sounds.filter((sound) => sound !== one)
    sounds = event.type === 'play' ? [...others, one] : others
    onplaying?.(sounds.length > 0)
  }
  const hug = $derived(growsWithWords(node) ? node.hug : undefined)
  const lean = $derived(leanOf(node))
  const sized = $derived(node.type === 'text' && node.size ? `${node.size}px` : null)
  const align = $derived(node.type === 'text' ? node.align : undefined)
  const layout = $derived([align, lean, hug, sized].join())
  $effect(() => {
    if (layout && editor) remeasure(editor)
  })
  const fitting = $derived({
    fit: node.type === 'text' && node.fit === true,
    html,
    size: sized,
    width: node.width,
    height: node.height,
  })
  const SMALLEST = 4
  function fitted(card: HTMLElement, wanted: typeof fitting) {
    const fit = (now: typeof wanted) => {
      card.style.fontSize = ''
      if (!now.fit) return
      const spills = () => card.scrollHeight > card.clientHeight + 1 || card.scrollWidth > card.clientWidth + 1
      if (!spills()) return
      let high = parseFloat(getComputedStyle(card).fontSize)
      let low = SMALLEST
      while (high - low > 0.5) {
        const middle = (low + high) / 2
        card.style.fontSize = `${middle}px`
        if (spills()) high = middle
        else low = middle
      }
      card.style.fontSize = `${low}px`
    }
    let latest = wanted
    const again = () => fit(latest)
    fit(wanted)
    if ('fonts' in document) void document.fonts.ready.then(again)
    return {
      update: (now: typeof wanted) => {
        latest = now
        fit(now)
      },
      destroy: hear(card, { load: again }, true),
    }
  }
  function onKey(event: KeyboardEvent) {
    if (event.key !== 'Escape' || overlays.layers) return
    event.preventDefault()
    event.stopPropagation()
    onleave?.()
  }
</script>

{#snippet missing()}
  <div class="missing">
    <Mascot mood="lost" size={28} />
    <p>Nothing here</p>
  </div>
{/snippet}

<div
  class="node"
  class:picked
  class:dimmed
  class:group={node.type === 'group'}
  class:shape={node.type === 'shape'}
  class:bare
  class:grows={growsWithWords(node)}
  class:hugs={hug}
  class:editing
  class:coloured={colour !== null}
  data-id={node.id}
  data-theme={paper ? 'light' : undefined}
  style:left="{node.x + (hug ? node.width * lean : 0)}px"
  style:top="{node.y}px"
  style:width={hug ? 'max-content' : `${node.width}px`}
  style:max-width={hug ? `${hug}px` : undefined}
  style:transform={hug && lean ? `translateX(${-lean * 100}%)` : undefined}
  style:height={growsWithWords(node) ? 'auto' : `${node.height}px`}
  style:min-height="{node.height}px"
  style:translate="{offset.x}px {offset.y}px"
  style:--card-colour={colour}
  style:--card-size={sized}
  style:text-align={align}
  onplaycapture={sounding}
  onpausecapture={sounding}
  onendedcapture={sounding}
  onemptiedcapture={sounding}
>
  {#if node.type === 'text'}
    {#if editing}
      <div class="editor" use:edit={words} onkeydowncapture={onKey}></div>
    {:else}
      <div
        class={['card orden-rendered', bare ? 'orden-on-card' : 'page']}
        use:pressable={drawnFrom}
        use:fitted={fitting}
      >
        <!-- eslint-disable-next-line svelte/no-at-html-tags -- the reader's own note, through the same renderer the reading view uses -->
        {@html html}
      </div>
    {/if}
  {:else if node.type === 'file'}
    {@const shown = fileShown(node.file)}
    {#if shown === 'picture'}
      {#if broken}
        {@render missing()}
      {:else}
        <img
          class="picture"
          src={instead ?? fileUrl(node.file, canvasPath, root)}
          alt={node.file}
          draggable="false"
          onerror={() => unloaded(node.file)}
        />
      {/if}
    {:else if shown === 'film'}
      <!-- svelte-ignore a11y_media_has_caption -->
      <video class="picture film" src={fileUrl(node.file, canvasPath, root)} controls preload="metadata"></video>
    {:else if shown === 'sound'}
      <div class="card sound">
        <span class="url orden-one-line">{node.file}</span>
        <audio src={fileUrl(node.file, canvasPath, root)} controls preload="metadata"></audio>
      </div>
    {:else if shown === 'pdf'}
      <CanvasPdf file={node.file} page={pageOfFile(node)} note={canvasPath} {root} box={node} {scale} {seen} />
    {:else if shown === 'file'}
      <div class="card link">
        <span class="url orden-one-line">{node.file}</span>
      </div>
    {:else if html}
      <!-- eslint-disable-next-line svelte/no-at-html-tags -- the note this card names, through the same renderer the reading view uses -->
      <div class="card page embed orden-rendered" use:pressable={drawnFrom}>{@html html}</div>
    {:else}
      {@render missing()}
    {/if}
  {:else if node.type === 'link'}
    <div class="card link">
      <span class="host orden-one-line">{host}</span>
      <span class="url orden-one-line">{node.url}</span>
    </div>
  {:else if node.type === 'shape'}
    <svg
      class="drawn"
      class:filled={node.fill}
      viewBox="0 0 {node.width} {node.height}"
      width={node.width}
      height={node.height}
      aria-hidden="true"
    >
      {#if node.shape === 'rect'}
        <rect x="1" y="1" width={Math.max(0, node.width - 2)} height={Math.max(0, node.height - 2)} rx="4" />
      {:else if node.shape === 'ellipse'}
        <ellipse
          cx={node.width / 2}
          cy={node.height / 2}
          rx={Math.max(0, node.width / 2 - 1)}
          ry={Math.max(0, node.height / 2 - 1)}
        />
      {:else if drawing}
        <path class={drawing.open ? 'stroke' : 'body'} d={drawing.d} />
        {#if head}
          <path
            class="point"
            d="M 0 0 L {-head.size} {-head.size * 0.5} L {-head.size} {head.size * 0.5} Z"
            transform="translate({head.x} {head.y}) rotate({head.angle})"
          />
        {/if}
      {/if}
    </svg>

    {#if editing}
      <div class="editor inside" use:edit={words} onkeydowncapture={onKey}></div>
    {:else if html}
      <!-- eslint-disable-next-line svelte/no-at-html-tags -- the reader's own words, through the same renderer the reading view uses -->
      <div class="card page inside orden-rendered" use:pressable={drawnFrom}>{@html html}</div>
    {/if}
  {:else if node.type === 'group' && node.label}
    <span class="label">{node.label}</span>
  {/if}
  {#if node.type === 'group'}
    {@const line = 1 / scale}
    <svg class="frame" aria-hidden="true">
      <rect
        x={line / 2}
        y={line / 2}
        width={Math.max(0, node.width - line)}
        height={Math.max(0, node.height - line)}
        rx={FRAME_ROUND}
        stroke-width={line}
        stroke-dasharray="{DASH * line} {GAP * line}"
      />
    </svg>
  {/if}
  {@render children?.()}
</div>

<style>
  .frame {
    position: absolute;
    inset: -1px;
    width: calc(100% + 2px);
    height: calc(100% + 2px);
    overflow: visible;
    pointer-events: none;
    fill: none;
    stroke: var(--card-colour, var(--line-strong));
  }
  .node.picked .frame {
    stroke: var(--accent);
  }
  .node {
    position: absolute;
    box-sizing: border-box;
    border: 1px solid var(--card-colour, var(--line-strong));
    border-radius: var(--radius-md);
    background: var(--surface);
    box-shadow:
      0 0 0 1px color-mix(in srgb, var(--accent) 0%, transparent),
      var(--shadow-sm);
    overflow: hidden;
    contain: strict;
    touch-action: none;
    transition:
      box-shadow var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out);
  }
  .node.coloured {
    background: color-mix(in srgb, var(--card-colour) 9%, var(--surface));
  }
  .node.dimmed {
    opacity: 0.25;
  }
  .node.picked {
    border-color: var(--accent);
    box-shadow:
      0 0 0 1px var(--accent),
      var(--shadow-md);
  }
  .node.editing {
    box-shadow:
      0 0 0 1px color-mix(in srgb, var(--accent) 0%, transparent),
      var(--shadow-md);
  }
  .node.group {
    background: color-mix(in srgb, var(--card-colour, var(--muted)) 7%, transparent);
    border-color: transparent;
    border-radius: var(--radius-lg);
    box-shadow: none;
    overflow: visible;
  }
  .node.shape {
    background: none;
    border: none;
    box-shadow: none;
    overflow: visible;
  }
  .node.shape.picked {
    box-shadow: none;
  }
  .node.bare,
  .node.bare.coloured {
    border-color: transparent;
    background: none;
    box-shadow: none;
  }
  .node.bare.coloured {
    --text-strong: var(--card-colour);
  }
  .node.bare.picked,
  .node.bare.editing {
    border-color: color-mix(in srgb, var(--accent) 55%, transparent);
    box-shadow: none;
  }
  .node.bare .card,
  .node.bare .editor :global(#write) {
    --table-edge: 6px;
    padding: 4px 6px;
    color: var(--card-colour, var(--text));
    font-size: var(--card-size, 16px);
  }
  .node.grows {
    min-width: 22px;
    contain: layout style;
    overflow: visible;
  }
  .node.grows.picked {
    z-index: var(--z-grip);
  }
  .node.grows > .card {
    height: auto;
    min-height: max(100%, calc(1.55em + 8px));
    overflow: visible;
    overflow-wrap: anywhere;
  }
  .node.grows .editor,
  .node.grows .editor :global(.cm-editor),
  .node.grows .editor :global(.cm-scroller) {
    height: auto;
    overflow: visible;
  }
  .node.hugs .editor :global(.cm-scroller) {
    container-type: normal;
  }
  .node:is(.bare, .shape) {
    text-shadow:
      0 0 2px var(--bg),
      0 0 1px var(--bg);
  }
  .drawn {
    display: block;
    overflow: visible;
    fill: none;
    stroke: var(--card-colour, var(--text-strong));
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .drawn.filled rect,
  .drawn.filled ellipse,
  .drawn.filled .body {
    fill: color-mix(in srgb, var(--card-colour, var(--muted)) 14%, transparent);
  }
  .drawn .point {
    fill: var(--card-colour, var(--text-strong));
    stroke: none;
  }
  .inside {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    text-align: center;
    pointer-events: none;
  }
  .inside :global(a[href]) {
    pointer-events: auto;
  }
  .editor.inside {
    pointer-events: auto;
    height: auto;
    text-align: start;
  }
  .editor.inside :global(.cm-editor) {
    height: auto;
  }
  .label {
    position: absolute;
    left: 2px;
    bottom: 100%;
    padding: 2px 6px;
    color: var(--card-colour, var(--muted-strong));
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    white-space: nowrap;
  }
  .card {
    width: 100%;
    height: 100%;
    padding: 8px 12px;
    overflow: hidden;
    color: var(--text);
    font-family: var(--font-content);
    font-size: var(--card-size, 13px);
    line-height: 1.55;
  }
  .card.page :global(> :first-child) {
    margin-top: 0;
  }
  .card.page :global(> :last-child) {
    margin-bottom: 0;
  }
  .card.page :global(h1),
  .card.page :global(h2),
  .card.page :global(h3) {
    margin: 0 0 4px;
    font-size: 1.15em;
    line-height: 1.3;
    color: var(--text-strong);
  }
  .card.page :global(:is(p, ul, ol)) {
    margin: 0 0 6px;
  }
  .card.page :global(:is(ul, ol)) {
    padding-inline-start: 1.2em;
  }
  .card.page :global(svg.tick) {
    vertical-align: -2px;
    fill: var(--line-strong);
  }
  .card :global(img) {
    max-width: 100%;
  }
  .card.page :global(code) {
    font-family: var(--font-mono);
    font-size: 0.92em;
  }
  .embed {
    color: var(--muted-strong);
  }
  .picture {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    user-select: none;
    -webkit-user-select: none;
  }
  .film {
    object-fit: contain;
    background: #000;
  }
  .sound {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    justify-content: center;
  }
  .sound audio {
    width: 100%;
  }
  .link {
    display: flex;
    flex-direction: column;
    gap: 2px;
    justify-content: center;
  }
  .host {
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-base);
    font-weight: var(--weight-strong);
  }
  .url {
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
  }
  .missing {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    height: 100%;
    overflow: hidden;
    padding: 8px 12px;
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
  }
  .missing p {
    margin: 0;
  }
  .editor {
    width: 100%;
    height: 100%;
    overflow: hidden;
  }
  .editor :global(.cm-editor) {
    height: 100%;
  }
  .editor :global(#write) {
    --table-edge: 12px;
    padding: 8px 12px;
    font-size: var(--card-size, 13px);
    line-height: 1.55;
  }
</style>
