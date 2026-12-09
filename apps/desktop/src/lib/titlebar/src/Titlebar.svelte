<script lang="ts">
  import { chrome } from '../../theme/src/api'
  import { keepFocus, SEARCH_MARK, UnsavedDot, viewport, Door, held } from '../../ui-kit/src/api'
  import { modes } from '../../modes/src/api'
  import SidebarToggle from './SidebarToggle.svelte'
  import { FileMark } from '../../marks/src/api'
  import { TabMark } from '../../marks/src/api'
  import { askPlace } from '../../save-place/src/api'
  import { isDraft } from '../../documents/src/api'
  import { TopStrips } from '../../pane-tree/src/api'
  import { HEADED_KINDS, TAB_KINDS } from '../../tab-kinds/src/api'
  import { closeWindow, currentWindow, isDesktop, platform } from '../../platform/src/api'
  import { scratchpadOn, swipeOpens, tabOverview, toggleTabOverview, workspace } from '../../workspace/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { WindowState } from '../../windows/src/api'
  import { topRow } from '../../panes/src/api'

  const {
    onpalette,
    onback = () => workspace.toggleSidebar(),
    panes = 0,
  }: {
    onpalette: () => void
    onback?: () => void
    panes?: number
  } = $props()
  const swiped = $derived(swipeOpens())
  const BACK_MARK = 'M8.2 2.2 3.9 6.5l4.3 4.3'
  const MORE_MARK = 'M3 6.5h.1M6.5 6.5h.1M10 6.5h.1'
  const SHARE_MARK = 'M6.5 1.8v6.4M4 4.3l2.5-2.5L9 4.3M3.6 6.8v3.4a1 1 0 0 0 1 1h3.8a1 1 0 0 0 1-1V6.8'
  const phone = $derived(viewport.device === 'phone')
  const phoneDoor = () => import('../../phone/src/api')
  const tabGrid = held(() => phoneDoor().then((one) => one.loadTabGrid()))
  const touchTabs = $derived(viewport.touch)
  const tabCount = $derived(workspace.tabsIn(workspace.panes.focusedId).length)
  const TAP = 10
  let grid = $state(false)
  let pressed: { x: number; y: number } | null = null
  function turned(event: PointerEvent) {
    const from = pressed
    pressed = null
    if (!from || !touchTabs) return
    const dx = event.clientX - from.x
    const dy = event.clientY - from.y
    const on = event.target
    void phoneDoor()
      .then((one) => one.tabSwipe())
      .then((one) => {
        if (one.turnTab(dx, dy) || Math.hypot(dx, dy) > TAP) return
        if (on instanceof Element && on.closest('[data-renames]')) rename()
      })
  }
  function rename() {
    const tab = showing
    if (tab)
      void phoneDoor()
        .then((one) => one.renaming())
        .then((one) => one.renameShown(tab))
  }
  function showMore(event: MouseEvent) {
    const from = event.currentTarget as HTMLElement
    void phoneDoor()
      .then((one) => one.noteMore())
      .then((one) => one.showNoteMore(from, phone ? { count: tabCount, show: () => (grid = true) } : null))
  }
  const shape = new WindowState()
  const maximized = $derived(shape.maximized)
  const mac = isDesktop && platform() === 'macos'
  const lights = $derived(mac && !shape.fullscreen)
  $effect(() => {
    if (lights) document.documentElement.dataset.lights = ''
    else delete document.documentElement.dataset.lights
  })
  const sideHolds = $derived(!!workspace.openOn('left') && !viewport.drawer && workspace.panes.fills === null)
  const listless = $derived(workspace.restored && !workspace.spaces.length && !workspace.tabs.length)
  const cornered = $derived(lights && !(workspace.panel && !viewport.drawer))
  const bare = $derived(!(isDesktop && !mac && modes.worn === 'orden'))
  $effect(() => (isDesktop ? shape.follow(currentWindow) : undefined))
  const only = $derived(workspace.panes.count === 1 || workspace.panes.fills ? workspace.panes.focused : null)
  const strips = $derived(only ?? topRow(workspace.panes.frame))
  let wide = $state(0)
  let leadWide = $state(0)
  let endWide = $state(0)
  const kept = { panes: 0, over: 0 }
  const strip = $derived.by(() => {
    if (workspace.panes.steady === null) {
      kept.panes = panes
      kept.over = endWide - wide + (panes || wide)
    }
    return { ...kept }
  })
  const title = $derived(scratchpadOn() ? 'Scratchpad' : (workspace.active?.shown ?? 'Orden'))
  const showing = $derived(viewport.touch && scratchpadOn() ? null : workspace.active)
  const renamable = $derived(
    !!showing && TAB_KINDS[showing.kind].fileDocument && (showing.path !== null || isDraft(showing.note)),
  )
  const sharable = $derived(!!showing?.path && HEADED_KINDS.has(showing.kind))
  function share() {
    const path = showing?.path
    if (path) void import('../../sharing/src/api').then((one) => one.shareThisFile(path))
  }
  async function minimize() {
    if (isDesktop) await (await currentWindow()).minimize()
  }
  async function toggleMaximize() {
    if (!isDesktop) return
    await shape.toggle(await currentWindow())
  }
</script>

{#snippet searchGlyph()}
  <button
    class="orden-glyph search"
    data-overview-keeps
    {@attach shortcuts.tip('Search', 'app.palette')}
    aria-label="Search notes and commands"
    onpointerdown={keepFocus}
    onmousedown={keepFocus}
    onclick={() => onpalette()}
  >
    <svg viewBox="0 0 13 13"><path d={SEARCH_MARK} /></svg>
  </button>
{/snippet}

{#snippet overviewGlyph()}
  <button
    class="orden-glyph overview"
    data-overview-keeps
    class:is-on={tabOverview.open}
    aria-pressed={tabOverview.open}
    {@attach shortcuts.tip('Tabs', 'app.tab-overview')}
    aria-label="Tabs"
    onpointerdown={keepFocus}
    onmousedown={keepFocus}
    onclick={() => toggleTabOverview()}
  >
    <svg viewBox="0 0 14 14"
      ><rect x="1.5" y="2.5" width="5" height="4" rx="1.2" /><rect x="7.5" y="2.5" width="5" height="4" rx="1.2" /><rect
        x="1.5"
        y="8"
        width="5"
        height="4"
        rx="1.2"
      /><rect x="7.5" y="8" width="5" height="4" rx="1.2" /></svg
    >
  </button>
{/snippet}

{#snippet rightToggle()}
  {#if viewport.touch}
    {#if workspace.right.length}
      <SidebarToggle side="right" />
    {/if}
  {:else}
    <SidebarToggle side="right" />
  {/if}
{/snippet}

{#snippet windowButtons()}
  {#if isDesktop && !mac}
    {#if modes.worn === 'orden'}
      <div class="controls" data-overview-keeps>
        <button onclick={minimize} aria-label="Minimize">
          <svg viewBox="0 0 10 10"><path d="M0 5h10" /></svg>
        </button>
        <button onclick={toggleMaximize} aria-label={maximized ? 'Restore' : 'Maximize'}>
          {#if maximized}
            <svg viewBox="0 0 10 10"><path d="M2.5 0.5h7v7M0.5 2.5h7v7h-7z" /></svg>
          {:else}
            <svg viewBox="0 0 10 10"><path d="M0.5 0.5h9v9h-9z" /></svg>
          {/if}
        </button>
        <button
          class="close"
          onclick={closeWindow}
          {@attach shortcuts.tip('Close', 'app.close-window')}
          aria-label="Close"
        >
          <svg viewBox="0 0 10 10"><path d="M0.5 0.5l9 9M9.5 0.5l-9 9" /></svg>
        </button>
      </div>
    {/if}
  {/if}
{/snippet}

{#snippet leftToggle()}
  {#if !listless}
    <SidebarToggle unseen={swiped} />
  {/if}
{/snippet}

<header
  class:lights={cornered}
  class:steady={workspace.panes.steady !== null}
  data-chrome="top"
  data-theme={chrome.theme}
  bind:clientWidth={wide}
  style:--panes-wide={strip.panes ? `${strip.panes}px` : undefined}
  style:--strip-lead={viewport.touch
    ? undefined
    : `max(0px, calc(var(--space-1) + var(--lights-start, 0px) + ${leadWide}px - var(--left-inset, var(--card-inset))))`}
  style:--strip-end={viewport.touch
    ? undefined
    : `max(0px, calc(${strip.over}px - var(--right-inset, var(--card-inset))))`}
  style:--steady-wide={workspace.panes.steady === null ? undefined : `${workspace.panes.steady}px`}
>
  {#if viewport.touch}
    {#if phone && !listless}
      <button class="orden-glyph back" data-phone-back aria-label="Back" onclick={onback}>
        <svg viewBox="0 0 13 13"><path d={BACK_MARK} /></svg>
      </button>
    {:else}
      {@render leftToggle()}
    {/if}

    <h1
      class="title"
      data-save-anchor
      data-turns-pages={touchTabs || undefined}
      onpointerdown={(event) => (pressed = { x: event.clientX, y: event.clientY })}
      onpointerup={turned}
      onpointercancel={() => (pressed = null)}
    >
      {#if showing}<TabMark tab={showing} />{:else if scratchpadOn()}<FileMark mark="scratchpad" />{/if}
      {#if renamable}
        <button
          type="button"
          class="name renames"
          data-renames
          aria-label="Rename {title}"
          aria-haspopup="dialog"
          onkeydown={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return
            event.preventDefault()
            rename()
          }}>{title}</button
        >
      {:else}
        <span class="name">{title}</span>
      {/if}
      {#if showing && isDraft(showing.note)}
        <button class="orden-glyph" aria-label="Save" onclick={() => askPlace(showing.id)}
          ><UnsavedDot pressable /></button
        >
      {/if}
    </h1>

    {#if touchTabs && tabCount && !phone}
      <button
        class="orden-glyph tabs"
        data-tabs-button
        aria-label="Tabs"
        aria-haspopup="dialog"
        onclick={() => (grid = true)}
      >
        <span class="count">{tabCount > 99 ? '99+' : tabCount}</span>
      </button>
    {/if}
    <Door open={grid} load={tabGrid} loud>
      {#snippet children(TabGrid)}<TabGrid onclose={() => (grid = false)} />{/snippet}
    </Door>

    {#if !phone}
      {@render searchGlyph()}
    {/if}
    {#if sharable}
      <button class="orden-glyph share" data-phone-share aria-label="Share" aria-haspopup="dialog" onclick={share}>
        <svg viewBox="0 0 13 13"><path d={SHARE_MARK} /></svg>
      </button>
    {/if}
    {#if showing}
      <button class="orden-glyph more" data-phone-more aria-label="More" aria-haspopup="menu" onclick={showMore}>
        <svg viewBox="0 0 13 13"><path d={MORE_MARK} /></svg>
      </button>
    {/if}
    {#if !phone}
      {@render rightToggle()}
    {/if}
    {@render windowButtons()}
  {:else}
    <div class="lead" bind:clientWidth={leadWide}>
      {#if !sideHolds}{@render leftToggle()}{/if}
      {@render searchGlyph()}
      {@render overviewGlyph()}
    </div>
    <div class="drag" data-tauri-drag-region></div>

    <div class="heads">
      <TopStrips frame={strips} />
    </div>

    <div class="end" class:bare bind:clientWidth={endWide}>
      {@render rightToggle()}
      {@render windowButtons()}
    </div>
  {/if}
</header>

<style>
  header {
    position: relative;
    height: var(--header-height);
    display: flex;
    align-items: stretch;
    flex: none;
    padding-inline-start: var(--space-1);
    user-select: none;
    -webkit-user-select: none;
    --overview-solid: calc(100% - 100% * var(--overview-bar, 0));
    background: color-mix(in srgb, var(--tab-frame) var(--overview-solid), transparent);
    box-shadow: inset 0 -1px color-mix(in srgb, var(--chrome-seam) var(--overview-solid), transparent);
  }
  header:has(:global([data-region='tabs'])) {
    box-shadow: none;
    overflow-x: clip;
  }
  header.lights {
    padding-left: var(--traffic-lights);
    --lights-start: var(--traffic-lights);
  }
  .lead,
  .end {
    flex: none;
    display: flex;
    align-items: stretch;
  }
  .end.bare {
    padding-inline-end: var(--space-1);
  }
  .heads {
    position: absolute;
    inset-block: 0;
    inset-inline-start: var(--left-inset, var(--card-inset));
    width: calc(var(--panes-wide, 100%) - var(--left-inset, var(--card-inset)) - var(--right-inset, var(--card-inset)));
    display: flex;
    pointer-events: none;
  }
  .heads > :global(*) {
    flex: 1;
  }
  .steady .heads {
    width: var(--steady-wide);
  }
  .overview,
  .search {
    align-self: center;
  }
  .drag {
    flex: 1;
    min-width: var(--space-5);
  }
  .controls {
    position: relative;
    flex: none;
    display: flex;
    opacity: 0.45;
    transition: opacity var(--dur-base) var(--ease-out);
  }
  header:hover .controls {
    opacity: 1;
  }
  .controls button {
    width: 44px;
    display: grid;
    place-items: center;
    border: none;
    background: none;
    color: var(--muted-strong);
    cursor: default;
    transition:
      background var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .controls button:hover {
      background: var(--surface-hover);
      color: var(--text-strong);
    }
    .controls button.close:hover {
      background: var(--danger);
      color: #fff;
    }
  }
  .controls button:active {
    background: var(--surface-press);
    color: var(--text-strong);
  }
  .controls button.close:active {
    background: color-mix(in srgb, var(--danger) 82%, black);
    color: #fff;
  }
  .controls svg {
    width: 10px;
    height: 10px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.1;
    stroke-linecap: square;
  }
  .title {
    flex: 1;
    min-width: 0;
    margin: 0;
    align-self: center;
    display: flex;
    align-items: center;
    gap: var(--row-gap);
    font-family: var(--font-ui);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
    color: var(--text-strong);
  }
  .name {
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .renames {
    min-width: var(--touch-target);
    min-height: var(--touch-target);
    padding: 0;
    border: none;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    -webkit-tap-highlight-color: transparent;
  }
  .renames:active {
    color: var(--accent);
  }
  :global([data-touch]) header {
    height: auto;
    background: none;
    box-shadow: inset 0 -1px var(--line);
    padding-top: var(--inset-top);
    padding-inline-end: var(--inset-right);
    padding-inline-start: calc(var(--inset-left) + (var(--row-height) - var(--icon-lg)) / 2);
  }
  :global([data-device='phone']) header {
    box-shadow: none;
  }
  .tabs .count {
    min-width: calc(var(--icon-lg) + 2px);
    height: calc(var(--icon-lg) + 2px);
    display: grid;
    place-items: center;
    padding: 0 2px;
    border: 1.5px solid currentColor;
    border-radius: var(--radius-sm);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .more svg {
    stroke-width: 2;
    stroke-linecap: round;
  }
  .back svg {
    stroke-width: 1.4;
  }
  :global([data-touch]) header:has(> :global([data-side-toggle='left']:not(.orden-said))) {
    padding-inline-start: var(--inset-left);
  }
  :global([data-touch]) header:has(> [data-phone-back]) {
    padding-inline-start: var(--inset-left);
  }
</style>
