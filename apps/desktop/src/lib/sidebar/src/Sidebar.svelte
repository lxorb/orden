<script lang="ts">
  import Clock from 'lucide/dist/esm/icons/clock.mjs'
  import Folder from 'lucide/dist/esm/icons/folder.mjs'
  import Link from 'lucide/dist/esm/icons/link.mjs'
  import ListTree from 'lucide/dist/esm/icons/list-tree.mjs'
  import MessageSquare from 'lucide/dist/esm/icons/message-square.mjs'
  import MoveVertical from 'lucide/dist/esm/icons/move-vertical.mjs'
  import NotepadText from 'lucide/dist/esm/icons/notepad-text.mjs'
  import Sparkle from 'lucide/dist/esm/icons/sparkle.mjs'
  import SquareCheckBig from 'lucide/dist/esm/icons/square-check-big.mjs'
  import type { IconNode } from 'lucide'
  import {
    ASK_MARK,
    carried,
    carrySection,
    CHATS_MARK,
    CountBadge,
    draggedSection,
    dropOver,
    edgePeek,
    FILES_MARK,
    GRAPH_MARK,
    isSectionDrag,
    landing,
    LINKS_MARK,
    longPress,
    menu,
    type MenuEntry,
    ORDER_MARK,
    OUTLINE_MARK,
    overlays,
    roving,
    SCRATCHPAD_MARK,
    scrollbar,
    segmented,
    TASKS_MARK,
    TIME_MARK,
    UnreadDot,
    viewport,
    fullscreen,
  } from '../../ui-kit/src/api'
  import { alone, swipeOpens, dropOnList, workspace, agentMarks, pullable } from '../../workspace/src/api'
  import { movesSection, headingAt, lineOf } from '../../documents/src/api'
  import { onMount, untrack } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { landsIn, dropTarget } from '../../tree/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { searching, sidebarPart } from '@orden/contracts'
  import { arriving } from '../../accounts/src/api'
  import { chatsShownIn, chatsUnreadIn, loadSharedSection, newSpace } from '../../spaces/src/api'
  import { panels, type Panel, type PanelSide } from '../../session/src/api'
  import {
    archiveSection,
    askPanel,
    chatsPanel,
    linksPanel,
    pagesNavigator,
    phoneTabsBar,
    phoneYou,
    scratchpadCard,
    searchPanel,
    tasksPanel,
    timePanel,
  } from '../../surfaces/src/api'
  import { bookmarkEntry, rowMenus } from '../../row-menu/src/api'
  import { DEEPEST, SHALLOWEST } from '../../space-kept/src/api'
  import { holdPanes, letPanes, SidebarWidth } from './sidebar-width.svelte'
  import { dur, fly, keepJson, onceAFrame, stored } from '../../platform/src/api'
  import { chatsOn, hiddenKinds, timeOn } from '../../gates/src/api'
  import { canWriteAt } from '../../sharing/src/api'
  import Bookmarks from './Bookmarks.svelte'
  import SidebarFoot from './SidebarFoot.svelte'
  import { SidebarToggle } from '../../titlebar/src/api'
  import SpaceSwitcher from './SpaceSwitcher.svelte'
  import Tree from './Tree.svelte'
  import { startup } from '../../launch/src/api'

  const {
    side = 'left',
    ongoto,
    onmovesection,
  }: {
    side?: PanelSide
    ongoto?: (line: number) => void
    onmovesection?: (from: number, to: number) => void
  } = $props()
  const rootDrop = $derived.by(() => {
    const root = workspace.activeSpace?.root
    return root !== undefined && dropTarget.lit(root)
  })
  function overRoot(event: DragEvent) {
    const root = workspace.activeSpace?.root
    const how = landing(event, shortcuts.platform)
    if (!how || !root) return
    const paths = carried()
    if (paths.length && !landsIn(paths, root, how)) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = how
    dropTarget.over(root)
  }
  function dropOnRoot(event: DragEvent) {
    event.preventDefault()
    dropTarget.clear()
    const root = workspace.activeSpace?.root
    if (root) dropOnList(event, root)
  }
  const HOLD_MARK = 'M4.6 2h4M6.6 2v3.2M4 5.2h5.2M6.6 5.2v5.6'
  const MORE_MARK = 'M3 6.5h.1M6.5 6.5h.1M10 6.5h.1'
  const ask = sidebarPart('ask')
  const pad = sidebarPart('scratchpad')
  const outlined = sidebarPart('outline')
  const unread = $derived(ask?.unread?.() ?? false)
  const phoneTabs = $derived(side === 'left' && viewport.device === 'phone')
  const padHere = $derived(side === 'right' && !viewport.touch)
  const offered = (id: Panel) =>
    workspace.fills(id) && (id !== 'chats' || chatsShownIn()) && (id !== 'time' || timeOn())
  const open = $derived(padHere ? workspace.rightShows !== null : workspace.openOn(side) !== null)
  let lastShown: Panel = untrack(() => workspace.openOn(side)) ?? 'tree'
  const showing = $derived.by((): Panel | 'scratchpad' => {
    if (side === 'right' && padHere && pad?.open?.()) return 'scratchpad'
    const open = workspace.openOn(side)
    const chosen = open ?? (side === 'right' ? (workspace.nextRight ?? lastShown) : lastShown)
    if (open) lastShown = open
    const twin = !open && workspace.openOn(side === 'left' ? 'right' : 'left') === chosen
    if (!twin && offered(chosen)) return chosen
    return mine.find((one) => one.id !== 'scratchpad' && !(twin && one.id === chosen))?.id ?? chosen
  })
  let entered = $state(untrack(() => !startup.reached('index')))
  onMount(() => {
    if (entered) return
    const next = requestAnimationFrame(() => (entered = true))
    return () => cancelAnimationFrame(next)
  })
  const shut = $derived(!open || !entered)
  const peek = $derived(side === 'left' && shut && edgePeek.out)
  let floating = $state(false)
  $effect(() => {
    if (peek) {
      floating = true
      return
    }
    if (!shut) {
      floating = false
      return
    }
    if (!untrack(() => floating)) return
    const settled = setTimeout(() => (floating = false), dur(130))
    return () => clearTimeout(settled)
  })
  let carrying = false
  let column = $state<HTMLElement>()
  $effect(() => {
    if (viewport.touch || side === 'right') return
    const stop = edgePeek.watch({
      may: () =>
        workspace.panel === null &&
        !viewport.drawer &&
        !fullscreen.on &&
        !alone.on &&
        workspace.panes.fills === null &&
        overlays.depth === 0,
      width: () => window.innerWidth,
      top: () => column?.getBoundingClientRect().top ?? 0,
      over: (x, y) => {
        const box = aside?.getBoundingClientRect()
        return !!box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
      },
      busy: () => {
        const on = document.activeElement
        const typing =
          !!on &&
          !!aside?.contains(on) &&
          (on.matches('input, textarea') || on.closest('[contenteditable="true"]') !== null)
        return carrying || typing || overlays.depth > 1
      },
    })
    const moved = (event: PointerEvent) => edgePeek.moved(event)
    const out = (event: MouseEvent) => {
      if (event.relatedTarget === null) edgePeek.away()
    }
    const carried = (event: DragEvent) => {
      carrying = event.type === 'dragstart' && !!aside?.contains(event.target as Node)
    }
    window.addEventListener('pointermove', moved, { passive: true })
    document.addEventListener('mouseout', out)
    window.addEventListener('dragstart', carried, true)
    window.addEventListener('dragend', carried, true)
    return () => {
      stop()
      window.removeEventListener('pointermove', moved)
      document.removeEventListener('mouseout', out)
      window.removeEventListener('dragstart', carried, true)
      window.removeEventListener('dragend', carried, true)
    }
  })
  $effect(() =>
    peek
      ? overlays.peek(
          () => edgePeek.hide(),
          () => [aside],
        )
      : undefined,
  )
  $effect(() => {
    if (!shut && side === 'left') untrack(() => edgePeek.hide())
  })
  let moving = $state(false)
  let wasShut = untrack(() => shut)
  $effect.pre(() => {
    if (shut === wasShut) return
    wasShut = shut
    moving = !viewport.touch && dur(1) > 0
    if (moving && !viewport.drawer) untrack(() => holdPanes(workspace.panes, side, column, shut))
  })
  $effect(() => () => letPanes(workspace.panes, side))
  const covering = $derived(
    side === 'right' && !viewport.drawer && (moving || (workspace.panes.steady !== null && !shut)),
  )
  function slid(event: TransitionEvent) {
    if (event.target !== event.currentTarget || event.propertyName !== 'width') return
    moving = false
    if (event.type === 'transitionend') letPanes(workspace.panes, side)
  }
  const PANELS: { id: Panel; label: string; path: string; icon: IconNode }[] = [
    { id: 'tree', label: 'Files', path: FILES_MARK, icon: Folder },
    { id: 'outline', label: 'Outline', path: OUTLINE_MARK, icon: ListTree },
    { id: 'tasks', label: 'Todos', path: TASKS_MARK, icon: SquareCheckBig },
    { id: 'chats', label: 'Chats', path: CHATS_MARK, icon: MessageSquare },
    { id: 'time', label: 'Time tracker', path: TIME_MARK, icon: Clock },
    { id: 'links', label: 'Links', path: LINKS_MARK, icon: Link },
    { id: 'ask', label: 'Ask', path: ASK_MARK, icon: Sparkle },
  ]
  $effect(() => {
    ask?.spaces?.(workspace.spaces.map((one) => one.id))
  })
  const mine = $derived.by(() => {
    const held = workspace.panelsOn(
      side,
      PANELS.map((one) => one.id),
    )
    const pads: { id: Panel | 'scratchpad'; label: string; path: string; icon: IconNode }[] = padHere
      ? [{ id: 'scratchpad', label: 'Scratchpad', path: SCRATCHPAD_MARK, icon: NotepadText }]
      : []
    const panelsHere: { id: Panel | 'scratchpad'; label: string; path: string; icon: IconNode }[] = held.flatMap((id) =>
      PANELS.filter((one) => one.id === id && offered(id)),
    )
    return [...panelsHere, ...pads]
  })
  const commandOf = (id: Panel | 'scratchpad') => `app.${id === 'tree' ? 'files' : id}`
  let firstPress: Panel | 'scratchpad' | null = null
  const choose = (id: Panel | 'scratchpad') =>
    id === 'scratchpad' ? workspace.showRight('scratchpad') : workspace.showPanel(id)
  let rowWidth = $state(0)
  let toolsWidth = $state(0)
  let markWidth = $state(0)
  let floorWidth = $state(0)
  let tablist = $state<HTMLElement>()
  $effect(() => {
    if (!rowWidth) return
    markWidth = tablist?.querySelector('svg')?.getBoundingClientRect().width ?? 0
    const tab = tablist?.querySelector('button')
    floorWidth = tab ? parseFloat(getComputedStyle(tab).minWidth) || 0 : 0
  })
  let nameWidth = $state(0)
  $effect(() => {
    const name = `[data-tab="${showing}"] .orden-segmented-name > span`
    nameWidth = rowWidth ? (tablist?.querySelector<HTMLElement>(name)?.scrollWidth ?? 0) : 0
  })
  const strip = $derived.by(() => {
    const room = rowWidth - 8 - (toolsWidth ? toolsWidth + 4 : 0) - nameWidth
    const shown = panels.tabsShown(mine.length, room, Math.max(markWidth + 8, floorWidth))
    return panels.splitTabs(mine, shown, (item) => item.id === showing)
  })
  function showBehind(event: MouseEvent) {
    menu.show(
      event,
      strip.behind.map((item) => ({
        label: item.label,
        icon: item.icon,
        hint: shortcuts.hint(commandOf(item.id)),
        run: () => choose(item.id),
      })),
      { title: 'More' },
    )
  }
  const GRAPHING = 'orden:links-graph'
  let graphing = $state(stored(GRAPHING) === true)
  const graph = (on: boolean) => keepJson(GRAPHING, (graphing = on))
  const depth = $derived(workspace.graphSettings.here.depth)
  const listing = $derived(workspace.shownTree)
  let marksListed = $state(false)
  let archived = $state(false)
  function showTabMenu(event: MouseEvent, id: Panel | 'scratchpad', label: string) {
    if (id === 'scratchpad') return
    event.preventDefault()
    const own = import('./panel-menu')
    const shown = (rows: MenuEntry[]) => menu.show(event, rows, { title: label })
    if (id !== 'tree') {
      const making = sidebarPart(id)?.menu?.() ?? Promise.resolve([])
      void Promise.all([own, making]).then(([{ panelMenu }, rows]) => shown(panelMenu(id, side, [...rows])))
      return
    }
    void Promise.all([rowMenus(), own]).then(([{ newFileRows }, { panelMenu }]) =>
      shown(panelMenu(id, side, newFileRows())),
    )
  }
  function showSpaceMenu(event: MouseEvent) {
    event.preventDefault()
    event.stopPropagation()
    void rowMenus().then(({ newFileRows }) => menu.show(event, newFileRows(), titleOfSpace()))
  }
  function titleOfSpace(): { title?: string } {
    const name = workspace.activeSpace?.name
    return name === undefined ? {} : { title: name }
  }
  function runBookmarked(text: string) {
    searching()?.show(text)
  }
  $effect(() => {
    if (showing === 'search') void workspace.loadTags()
  })
  const held = $derived(workspace.held)
  const holdable = $derived(showing !== 'scratchpad' && workspace.holdable(showing))
  const picking = $derived(!phoneTabs && mine.length > 1)
  const tooled = $derived(
    holdable ||
      showing === 'links' ||
      showing === 'search' ||
      (sidebarPart(showing)?.tools ?? []).some((tool) => tool.shown?.() ?? true),
  )
  function jump(line: number) {
    const tab = workspace.panelTab
    if (tab && tab.id !== workspace.activeTabId) workspace.activate(tab.id)
    ongoto?.(line)
  }
  let headingWords = $state<(text: string) => string>()
  onMount(() => {
    import('@orden/markdown/escapes').then(
      (one) => (headingWords = one.headingWords),
      () => undefined,
    )
  })
  const headingName = (text: string): string => headingWords?.(text) ?? text
  const shallowest = $derived(workspace.headings.reduce((least, heading) => Math.min(least, heading.level), 6))
  const current = $derived.by(() => {
    if (showing !== 'outline') return -1
    const tab = workspace.panelTab
    const headings = workspace.headings
    if (!tab || !headings.length) return -1
    const line = tab.line ?? lineOf(tab.doc, tab.cursor ?? 0)
    return headingAt(headings, line)
  })
  let outline = $state<HTMLElement>()
  let dropAt = $state<number | null>(null)
  let dropAbove = $state(false)
  let dragging = $state<number | null>(null)
  function startSection(event: DragEvent, at: number) {
    carrySection(event.dataTransfer, at)
    dragging = at
  }
  function endSection() {
    dropAt = null
    dragging = null
  }
  function overSection(event: DragEvent, at: number) {
    if (!isSectionDrag(event.dataTransfer)) return
    if (dragging !== null && !movesSection(workspace.headings, dragging, at)) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    dropAt = at
    dropAbove = dragging !== null && dragging > at
  }
  function dropSection(event: DragEvent, at: number) {
    event.preventDefault()
    const from = draggedSection(event.dataTransfer)
    endSection()
    if (from !== null) onmovesection?.(from, at)
  }
  function headingMenu(at: number, text: string): MenuEntry[] {
    return [...bookmarkEntry(workspace.bookmarks.forHeading(workspace.panelNote, text)), ...moveSectionEntries(at)]
  }
  function moveSectionEntries(at: number): MenuEntry[] {
    if (!viewport.touch) return []
    const targets = workspace.headings
      .map((heading, index) => ({ id: String(index), label: headingName(heading.text), index }))
      .filter((one) => movesSection(workspace.headings, at, one.index))
    if (!targets.length) return []
    return [
      {
        label: 'Move',
        icon: MoveVertical,
        run: () => {
          void (async () => {
            const { prompt } = await import('../../ui-kit/src/api')
            const to = await prompt.find({
              title: 'Move after',
              options: targets.map((one) => ({ id: one.id, label: one.label })),
              placeholder: 'Heading',
            })
            if (to !== null) onmovesection?.(at, Number(to))
          })()
        },
      },
    ]
  }
  $effect(() => {
    const list = outline
    if (!list || current < 0) return
    const soon = onceAFrame(() => list.querySelector('.row.is-on')?.scrollIntoView({ block: 'nearest' }))
    soon()
    return () => soon.cancel()
  })
  const place = $derived(workspace.shownSpaces.findIndex((one) => one.id === workspace.activeSpaceId))
  let direction = $state(1)
  let lastPlace = -1
  $effect.pre(() => {
    direction = place >= lastPlace ? 1 : -1
    lastPlace = place
  })
  let stack = $state<HTMLElement>()
  let arrived = untrack(() => workspace.activeSpaceId)
  $effect(() => {
    const id = workspace.activeSpaceId
    if (id === arrived) return
    arrived = id
    if (['scratchpad', 'time', 'ask'].includes(untrack(() => showing))) return
    slideIn(
      untrack(() => stack),
      untrack(() => direction),
    )
  })
  const slideIn = (node: HTMLElement | undefined, toward = 1) =>
    node?.animate(
      [
        { transform: `translateY(${16 * toward}px)`, opacity: 0 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: dur(220), easing: 'cubic-bezier(0.215, 0.61, 0.355, 1)' },
    )
  let kept: (Panel | 'scratchpad')[] = []
  const opened = $derived.by(() => (kept = kept.includes(showing) ? kept : [...kept, showing]))
  function keeps(node: HTMLElement, on: boolean) {
    let top = 0
    const heard = () => {
      if (!node.hidden) top = node.scrollTop
    }
    node.addEventListener('scroll', heard, { passive: true })
    return {
      update(next: boolean) {
        if (next && !on) {
          node.scrollTop = top
          slideIn(node)
        }
        on = next
      },
      destroy: () => node.removeEventListener('scroll', heard),
    }
  }
  const size = new SidebarWidth(() => side)
  let aside = $state<HTMLElement>()
  let asideWidth = $state(0)
  $effect(() => () => size.release())
  $effect(() => size.dock(!shut && !viewport.touch))
  function onEdgeKey(event: KeyboardEvent) {
    if (viewport.touch) return
    if (size.step(event.key, aside)) event.preventDefault()
  }
</script>

{#snippet label(text: string)}<span class="orden-row-label" dir="auto">{text}</span>{/snippet}

<div
  bind:this={column}
  class="column"
  class:right={side === 'right'}
  class:shut
  class:floating
  class:peek
  class:moving
  class:resizing={size.dragging}
  ontransitionend={slid}
  ontransitioncancel={slid}
  inert={shut && !peek && !viewport.drawer}
  data-covers={covering ? '' : undefined}
  style:--panel-width={size.pixels !== null && !viewport.touch ? `${size.pixels}px` : undefined}
  style:--panel-share={size.share}
>
  <aside
    bind:this={aside}
    bind:clientWidth={asideWidth}
    data-region={side === 'right' ? 'right' : undefined}
    data-sidebar
    data-covers={peek ? 'edge' : floating ? '' : undefined}
    aria-label={side === 'right' ? 'Right sidebar' : `${workspace.activeSpace?.name ?? 'Space'} panel`}
    class:resizing={size.dragging}
    class:right={side === 'right'}
  >
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
      class="edge"
      role="separator"
      aria-orientation="vertical"
      aria-label="Panel width"
      aria-valuemin={size.narrowest}
      aria-valuemax={size.widest}
      aria-valuenow={Math.round(size.pixels ?? asideWidth) || size.narrowest}
      tabindex="0"
      title="Drag to resize"
      onpointerdown={(event) => size.start(event, aside)}
      ondblclick={() => size.reset()}
      onkeydown={onEdgeKey}
    ></div>

    {#snippet tools()}
      <div class="tools" bind:clientWidth={toolsWidth}>
        {#if holdable || showing === 'links'}
          {#if holdable}
            <button
              class="orden-glyph tool"
              class:active={held}
              title={held ? 'Follow the open note' : 'Stay on this note'}
              aria-label={held ? 'Follow the open note' : 'Stay on this note'}
              aria-pressed={held}
              onclick={() => workspace.holdPanel(held ? null : (workspace.panelTab?.id ?? null))}
            >
              <svg viewBox="0 0 13 13"><path d={HOLD_MARK} /></svg>
            </button>
          {/if}
          {#if showing === 'links'}
            {#if graphing}
              <button
                class="orden-glyph depth"
                title="Depth"
                aria-label="Depth"
                onclick={() =>
                  workspace.graphSettings.set({
                    depth: depth >= DEEPEST ? SHALLOWEST : depth + 1,
                  })}
                transition:fly={{ x: 10, duration: dur(130), easing: cubicOut }}
              >
                {depth}
              </button>
            {/if}
            <button
              class="orden-glyph tool"
              class:active={graphing}
              title="Graph"
              aria-label="Graph"
              aria-pressed={graphing}
              onclick={() => graph(!graphing)}
            >
              <svg viewBox="0 0 13 13"><path d={GRAPH_MARK} /></svg>
            </button>
          {/if}
        {/if}
        {#if showing === 'search'}
          <button
            class="orden-glyph tool"
            title="Sort"
            aria-label="Sort"
            aria-haspopup="menu"
            onclick={(event) => showTabMenu(event, 'search', 'Search')}
          >
            <svg viewBox="0 0 13 13"><path d={ORDER_MARK} /></svg>
          </button>
        {/if}
        {#each (sidebarPart(showing)?.tools ?? []).filter((tool) => tool.shown?.() ?? true) as tool (tool.id)}
          <button
            class="orden-glyph tool"
            data-tool={tool.id}
            {@attach shortcuts.tip(tool.label, tool.command ?? null)}
            aria-label={tool.label}
            onclick={() => tool.run()}
          >
            <svg viewBox="0 0 13 13"><path d={tool.mark} /></svg>
          </button>
        {/each}
      </div>
    {/snippet}

    {#if side === 'left'}
      <div class="head" data-region="space">
        {#if viewport.drawer || (!viewport.touch && !shut)}
          <SidebarToggle unseen={swipeOpens()} />
        {/if}

        <SpaceSwitcher />
        {#if phoneTabs}
          {@render tools()}
          {#await phoneYou() then PhoneYou}
            <PhoneYou />
          {/await}
        {/if}
      </div>
    {/if}

    <div
      class="switch"
      class:lone={!picking}
      hidden={side === 'left' && !picking && (phoneTabs || !tooled)}
      bind:clientWidth={rowWidth}
    >
      {#if picking}
        <div
          bind:this={tablist}
          class="orden-segmented has-names panels"
          data-region={side === 'left' ? 'panels' : undefined}
          use:roving={{
            across: true,
            rows: '[role=tab]',
            current: '[aria-selected=true]',
            wrap: true,
            follow: (tab) => {
              if (!tab.classList.contains('behind')) tab.click()
            },
          }}
          role="tablist"
          aria-label="Panels"
          use:segmented
        >
          {#each strip.drawn as item (item.id)}
            <button
              class:on={showing === item.id}
              data-tab={item.id}
              role="tab"
              {@attach shortcuts.tip(item.label, commandOf(item.id))}
              aria-label={item.id === 'ask' && unread ? `${item.label}, unread` : item.label}
              aria-selected={showing === item.id}
              onclick={(event) => {
                if (event.detail > 1) return
                firstPress = item.id
                choose(item.id)
              }}
              ondblclick={() => {
                const id = firstPress ?? item.id
                void sidebarPart(id)?.toTab?.()
              }}
              oncontextmenu={(event) => showTabMenu(event, item.id, item.label)}
              use:longPress={(event) => showTabMenu(event, item.id, item.label)}
            >
              <svg viewBox="0 0 13 13"><path d={item.path} /></svg>
              <span class="orden-segmented-name" aria-hidden="true"><span>{item.label}</span></span>
              {#if item.id === 'ask'}
                <CountBadge count={agentMarks.waiting} corner />
              {/if}
              {#if (item.id === 'ask' && unread) || (item.id === 'chats' && chatsUnreadIn())}
                <UnreadDot corner />
              {/if}
            </button>
          {/each}
          {#if strip.behind.length}
            <button
              class="behind"
              role="tab"
              aria-selected="false"
              aria-haspopup="menu"
              title="More"
              aria-label="More"
              onclick={showBehind}
            >
              <svg viewBox="0 0 13 13"><path d={MORE_MARK} /></svg>
            </button>
          {/if}
        </div>
      {/if}

      {#if !phoneTabs}{@render tools()}{/if}
    </div>

    <div class="stack" bind:this={stack}>
      {#each opened as id (id)}
        <div
          class="body"
          data-region={side === 'left' && id === showing ? 'list' : undefined}
          data-panel={id}
          hidden={id !== showing}
          inert={id !== showing}
          use:scrollbar={id}
          use:pullable
          use:keeps={id === showing}
        >
          {#if held && holdable && id === showing}
            <p class="holding">{workspace.panelTab?.shown ?? ''}</p>
          {/if}

          {#if id === 'tree'}
            {#await import('./SyncNotice.svelte') then notice}
              <notice.default />
            {/await}
            {#if listing}
              <Bookmarks
                onsearch={runBookmarked}
                nameOf={headingName}
                onlisted={(one: boolean) => (marksListed = one)}
              />

              {#if marksListed || (workspace.archive.any && archived)}
                <div class="orden-section">
                  Workspace
                  {#if !phoneTabs && hiddenKinds.offers('note') && canWriteAt(workspace.activeSpace?.root ?? '')}
                    <button
                      class="orden-glyph is-add"
                      aria-label="New note"
                      onclick={() => workspace.createNote()}
                      oncontextmenu={showSpaceMenu}
                      use:longPress={showSpaceMenu}
                    >
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
                    </button>
                  {/if}
                </div>
              {/if}
              <Tree tree={listing} />

              {#if !workspace.files.length && !arriving.coming.size && hiddenKinds.offers('note') && canWriteAt(workspace.activeSpace?.root ?? '')}
                {#if phoneTabs}
                  {#await import('../../mascot/src/api') then { Mascot }}
                    <div class="bare"><Mascot mood="bored" size={40} /><span>No notes yet</span></div>
                  {/await}
                {:else}
                  <button class="empty" onclick={() => workspace.createNote()}>New note</button>
                {/if}
              {/if}

              {#if workspace.archive.any}
                {#await archiveSection() then Archive}
                  <Archive onshown={(one: boolean) => (archived = one)} />
                {/await}
              {/if}

              {#if workspace.active?.note.shared}
                {#await loadSharedSection() then Shared}<Shared.default />{/await}
              {/if}

              <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
              <div
                class="rest"
                data-space-rest
                class:dropping={rootDrop}
                oncontextmenu={showSpaceMenu}
                use:longPress={showSpaceMenu}
                onclick={() => workspace.cancelNaming()}
                use:dropOver={overRoot}
                ondragleave={() => dropTarget.clear()}
                ondrop={dropOnRoot}
              ></div>
            {:else}
              <button class="empty" onclick={() => newSpace()}>Create a space</button>
            {/if}
          {:else if id === 'outline'}
            {#if outlined?.covers?.()}
              {#await pagesNavigator() then PagesNavigator}
                <PagesNavigator />
              {/await}
            {:else if workspace.headings.length}
              <ul
                bind:this={outline}
                use:roving={{
                  current: '.is-on',
                  open: (row) => jump(Number(row.dataset.line ?? 0)),
                  peek: (row) => {
                    jump(Number(row.dataset.line ?? 0))
                    row.focus()
                  },
                  menu: (row, at) => row.dispatchEvent(at),
                }}
              >
                {#each workspace.headings as heading, index (index)}
                  {@const text = headingName(heading.text)}
                  {@const about = (event: MouseEvent) =>
                    menu.show(event, headingMenu(index, heading.text), { title: text })}
                  <li>
                    <button
                      class="orden-row is-short row heading"
                      class:is-on={index === current}
                      class:above={dropAt === index && dropAbove}
                      class:below={dropAt === index && !dropAbove}
                      data-line={heading.line}
                      style:--level={heading.level - shallowest}
                      draggable="true"
                      onclick={() => jump(heading.line)}
                      oncontextmenu={about}
                      use:longPress={about}
                      ondragstart={(event) => startSection(event, index)}
                      use:dropOver={(event) => overSection(event, index)}
                      ondragleave={() => (dropAt = null)}
                      ondragend={endSection}
                      ondrop={(event) => dropSection(event, index)}
                    >
                      {@render label(text)}
                    </button>
                  </li>
                {/each}
              </ul>
            {/if}

            {#if workspace.footnotes.length}
              <p class="orden-section">Footnotes<span>{workspace.footnotes.length}</span></p>
              <ul>
                {#each workspace.footnotes as note (note.id)}
                  {@const text = note.text}
                  <li>
                    <button
                      class="orden-row is-short row note"
                      class:is-quiet={!note.used}
                      onclick={() => jump(note.line)}
                    >
                      <span class="orden-row-mark note-id">{note.id}</span>
                      {@render label(text)}
                    </button>
                  </li>
                {/each}
              </ul>
            {/if}
          {:else if id === 'tasks'}
            {#await tasksPanel() then TodosPanel}
              <TodosPanel />
            {/await}
          {:else if id === 'chats' && chatsOn()}
            {#await chatsPanel() then ChatsPanel}
              <ChatsPanel />
            {/await}
          {:else if id === 'time'}
            {#await timePanel() then TimePanel}
              <TimePanel />
            {/await}
          {:else if id === 'ask'}
            {#await askPanel() then AskPanel}
              <AskPanel {ongoto} />
            {/await}
          {:else if id === 'links'}
            {#await linksPanel() then Links}
              <Links {ongoto} graph={graphing} {depth} onlist={() => graph(false)} />
            {/await}
          {:else if id === 'scratchpad'}
            {#await scratchpadCard() then Card}
              <Card docked />
            {/await}
          {:else if id === 'search'}
            {#await searchPanel() then SearchPanel}
              <SearchPanel {ongoto} />
            {/await}
          {/if}
        </div>
      {/each}
    </div>

    {#if side === 'left' && !phoneTabs}
      <SidebarFoot />
    {/if}
    {#if phoneTabs}
      {#await phoneTabsBar() then PhoneTabs}
        <PhoneTabs {unread} />
      {/await}
    {/if}
  </aside>
</div>

<style>
  .column {
    flex: none;
    display: flex;
    min-height: 0;
    --panel-cap: max(var(--panel-narrowest), var(--panel-room) * var(--panel-share, 1));
    width: min(var(--panel-width, var(--sidebar-width)), var(--panel-cap, 100vw));
    transition:
      width var(--dur-base) var(--ease-out),
      visibility 0s;
  }
  .column.right {
    justify-content: flex-end;
  }
  .column.shut {
    width: 0;
    visibility: hidden;
    transition:
      width var(--dur-base) var(--ease-out),
      visibility 0s var(--dur-base);
  }
  :global(:root:not([data-touch], [data-drawer])) .column.shut:not(.moving, .right, .peek) aside {
    transform: translateX(calc(-100% - var(--card-inset) - var(--space-6)));
  }
  :global(:root:not([data-touch], [data-drawer])) .column.right.shut:not(.moving, .peek) aside {
    transform: translateX(calc(100% + var(--card-inset) + var(--space-6)));
  }
  .column.shut.floating {
    position: relative;
    visibility: visible;
    overflow: visible;
    transition: none;
  }
  .column.shut.floating aside {
    position: absolute;
    inset-block: var(--card-inset);
    inset-inline-start: var(--card-inset);
    z-index: var(--z-drawer);
    border: 0;
    border-radius: var(--card-radius);
    background:
      linear-gradient(var(--side-ground), var(--side-ground)),
      linear-gradient(var(--chrome-ground), var(--chrome-ground)), var(--bg);
    box-shadow:
      var(--card-shadow),
      0 0 0 1px var(--card-edge),
      var(--shadow-lg);
    transition: transform var(--dur-fast) var(--ease-out) -16ms;
  }
  .column.shut.floating.peek aside {
    transform: none;
  }
  .column.moving,
  .column.shut {
    overflow: clip;
  }
  .column.resizing {
    transition: none;
  }
  :global([data-touch]) .column {
    display: contents;
  }
  :global([data-touch]:not([data-drawer])) .column.shut aside {
    display: none;
  }
  aside {
    position: relative;
    width: min(var(--panel-width, var(--sidebar-width)), var(--panel-cap, 100vw));
    flex: none;
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-inline-end: 1px solid var(--chrome-seam);
    background: var(--side-ground, var(--side-bar-bg-color));
  }
  aside.right {
    border-inline-end: 0;
    border-inline-start: 1px solid var(--chrome-seam);
  }
  :global([data-drawer][data-narrow]) aside {
    border-inline: 0;
  }
  .edge {
    position: absolute;
    top: 0;
    bottom: 0;
    inset-inline-end: -4px;
    width: 8px;
    z-index: var(--z-lifted);
    cursor: col-resize;
  }
  aside.right .edge {
    inset-inline-end: auto;
    inset-inline-start: -4px;
  }
  aside.right .edge::after {
    inset-inline-start: auto;
    inset-inline-end: 3px;
  }
  .edge::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    inset-inline-start: 3px;
    width: 2px;
    background: transparent;
    transition: background var(--dur-fast) var(--ease-out);
  }
  .edge:hover::after,
  aside.resizing .edge::after {
    background: var(--accent);
  }
  .head {
    position: relative;
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-height: var(--header-height);
    padding: 0 var(--space-1);
  }
  :global([data-lights]) .head {
    padding-inline-start: var(--traffic-lights);
  }
  .switch {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    padding: 0 var(--space-1) var(--space-2);
  }
  .switch[hidden] {
    display: none;
  }
  aside.right .switch.lone::before {
    content: '';
    height: calc(var(--row-height) + 6px);
  }
  aside.right .switch {
    padding-top: var(--space-2);
  }
  :global([data-drawer]) aside.right .switch {
    padding-top: calc(var(--space-2) + var(--inset-top));
  }
  .switch .orden-segmented {
    flex: 0 1 auto;
    min-width: 0;
  }
  .panels button {
    padding: 0 var(--space-2);
  }
  .switch .orden-segmented button {
    min-width: 0;
  }
  :global([data-touch]) .switch .orden-segmented button {
    min-width: var(--touch-target);
  }
  .switch .orden-segmented button svg {
    flex: none;
  }
  .tools {
    flex: none;
    margin-inline-start: auto;
  }
  .head .tools:not(:empty) ~ :global(.coming) {
    display: none;
  }
  .head .tools ~ :global(.you) {
    margin-inline-start: 0;
  }
  .holding {
    margin: 0;
    padding: 0 var(--row-pad) var(--space-1);
    color: var(--muted);
    font-size: var(--text-xs);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tools {
    display: flex;
    align-items: stretch;
    gap: 2px;
  }
  .tools button {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
  }
  .tools button.active {
    background: var(--surface-selected);
    color: var(--accent);
  }
  button:focus-visible {
    outline-offset: -1px;
  }
  .stack {
    position: relative;
    flex: 1;
    min-height: 0;
  }
  .body[hidden] {
    display: none;
  }
  .body {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 0 var(--space-1) var(--space-4);
  }
  aside:has(:global([data-phone-add])) .body {
    padding-bottom: calc(var(--touch-row) + 2 * var(--space-4));
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .heading {
    position: relative;
    padding-inline-start: calc(var(--row-pad) + var(--level) * var(--row-indent));
    opacity: calc(1 - var(--level) * 0.09);
    transition: transform var(--dur-fast) var(--ease-out);
  }
  .note-id {
    align-self: start;
    margin-top: 0.3em;
    color: var(--accent);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
  }
  .heading.above::before,
  .heading.below::after {
    content: '';
    position: absolute;
    left: 4px;
    right: 4px;
    height: 2px;
    border-radius: 1px;
    background: var(--accent);
  }
  .heading.above::before {
    top: -1px;
  }
  .heading.below::after {
    bottom: -1px;
  }
  .heading.is-on {
    opacity: 1;
  }
  @media (hover: hover) {
    .heading:hover {
      transform: translateX(2px);
    }
  }
  .rest {
    flex: 1;
    min-height: var(--space-6);
    margin-bottom: calc(-1 * var(--space-4));
  }
  .rest.dropping {
    box-shadow: inset 0 0 0 1px var(--accent);
    border-radius: var(--radius-row);
    background: var(--accent-soft);
  }
  .bare {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    color: var(--muted);
    font-size: var(--touch-text);
  }
  .empty {
    width: 100%;
    min-height: var(--row-height);
    margin-top: var(--space-2);
    padding: var(--space-3);
    border: 1px dashed var(--line-strong);
    border-radius: var(--radius-md);
    background: none;
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-row);
    cursor: default;
    transition:
      border-color var(--dur-base) var(--ease-out),
      color var(--dur-base) var(--ease-out);
  }
  .empty:hover {
    border-color: var(--accent);
    color: var(--accent);
  }
  .empty:active {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
  }
  svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.35;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .switch svg {
    width: var(--icon-lg);
    height: var(--icon-lg);
  }
  :global([data-drawer]) aside {
    width: min(78vw, 20rem);
  }
  :global([data-touch]) .edge {
    display: none;
  }
  :global([data-drawer][data-narrow]) aside {
    flex: 1;
    width: auto;
    min-width: 0;
    background: var(--bg);
  }
  :global([data-touch]:not([data-drawer])) aside {
    width: 20rem;
    animation: dock var(--dur-base) var(--ease-out);
  }
  @keyframes dock {
    from {
      opacity: 0;
      transform: translateX(-12px);
    }
  }
  :global([data-touch]) .head {
    padding-top: var(--inset-top);
  }
  :global([data-touch]) .body {
    padding-bottom: var(--space-4);
  }
  .body[data-panel='ask'] {
    overflow: hidden;
    padding: 0;
  }
  aside:has(:global(.ask.is-empty)) [data-tool='new-chat'] {
    display: none;
  }
  :global([data-touch]) .empty {
    font-size: var(--touch-text);
  }
</style>
