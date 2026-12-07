<script lang="ts">
  import { webDownloads } from './lib/web-tab/src/api'
  import { onDestroy, tick, untrack } from 'svelte'
  import { moveSection, isDraft, scanHeadings } from './lib/documents/src/api'
  import {
    busy,
    closeOnBack,
    currentPlatform,
    menu,
    overlays,
    pageHeight,
    paneCorners,
    prompt,
    reloading,
    Screens,
    said,
    scrollerOf,
    showField,
    textFieldOf,
    viewport,
    escapeLeaves,
    fullscreen,
    linkScroll,
    type ScrollEnd,
    systemMenu,
    Door,
  } from './lib/ui-kit/src/api'
  import { EditorView, landOnLine, setVimCommands, showLine, topLine } from '@orden/editor'
  import { OUTSIDE_FOLDER, whenLoaded } from '@orden/contracts'
  import { iconChoice } from './lib/icon-picker/src/api'
  import { PaneTree } from './lib/pane-tree/src/api'
  import {
    FirstScreen,
    loadSizeBadge,
    loadStorageWarning,
    FirstSync,
    loadProgress,
    StatusBar,
    PadColumn,
    loadPullMark,
  } from './lib/frame/src/api'
  import { Sidebar, Tree } from './lib/sidebar/src/api'
  import { spaceKept, treeView } from './lib/spaces/src/api'
  import { loadUpdateNotice, loadWhatsNew, updates } from './lib/updates/src/api'
  import { startup, Stops } from './lib/launch/src/api'
  import { renamed } from './lib/launch/src/renamed.svelte'
  import { account, arriving, usage } from './lib/accounts/src/api'
  import { joining, JoinShell, share, sharedWithYou } from './lib/sharing/src/api'
  import { pageLock } from './lib/page-lock/src/api'
  import {
    drawer,
    drawerFollowing,
    rightDrawer,
    swipeOpens,
    alone,
    hasStatusBar,
    paletteWords,
    tabOverview,
    workspace,
    writeNew,
    pull,
  } from './lib/workspace/src/api'
  import { assetUrl, invoke, isDesktop, isNative, platform, storedText } from './lib/platform/src/api'
  import { chrome, theme } from './lib/theme/src/api'
  import { paintCodePalette } from './lib/highlight/src/api'
  import { pages } from './lib/pages/src/api'
  import { inRooms, personFace, rooms } from './lib/collab/src/api'
  import { search } from './lib/search/src/api'
  import { settings } from './lib/settings/src/api'
  import { paletteDoor } from './lib/palette/src/api'
  import { hiddenKinds } from './lib/gates/src/api'
  import {
    contextMenu,
    fillBar,
    formatBar as formatBarDoor,
    fullscreenWayOut,
    guestCorner,
    sharedSidebar,
    historySheet,
    iconPicker,
    joinSheet,
    feedbackSheet,
    importSheet,
    exportSheet,
    spacePickerDialog,
    tabOverviewLayer,
    hostPickerDialog,
    promptSheet,
    quickAddSheet,
    quickSheet,
    recordingPill,
    renameNotice,
    joinPending,
    rewriteSheet,
    signInSheet,
    undoToastNotice,
    formerLeftNotice,
    keysMovedNotice,
    outsideNotice,
    crashAsk,
    crashAskDue,
  } from './lib/surfaces/src/api'
  import { start } from './lib/start'
  import { chatStore, rewritingStore } from './lib/ai-chat/src/api'
  import { sync } from './lib/sync-store/src/api'
  import { SidebarToggle, Titlebar } from './lib/titlebar/src/api'
  import Region from './Region.svelte'
  import { choices, modes, watchTextSize } from './lib/modes/src/api'
  import { links } from './lib/link-index/src/api'
  import { windowDocuments } from './lib/windows/src/api'
  import { type ShownTab, views, viewShowing, WhenShown } from './lib/panes/src/api'
  import { sidebarKey, used } from './lib/file-undo/src/api'
  import { saveFront } from './lib/save-place/src/api'
  import { shown as pad } from './lib/scratchpad/src/api'
  import { type TabKind, TAB_KINDS } from './lib/tab-kinds/src/api'
  import { doubleTaps, shortcuts } from './lib/shortcuts/src/api'
  import type { AppContext } from './lib/shortcuts/src/api'
  import { firstSpaceDoor, gate, loadGuide, loadSetup, SetupShell } from './lib/onboarding/src/api'

  if (renamed.showing) void renameNotice.ask()
  if (__AI__ && isDesktop) {
    setTimeout(() => {
      void import('./lib/ai-providers/src/api')
        .then((one) => one.checkKeysMoved())
        .then((say) => (say ? keysMovedNotice.ask() : undefined))
    }, 3000)
  }
  if (isDesktop && storedText(OUTSIDE_FOLDER) !== null) void outsideNotice.ask()
  if (isDesktop && (globalThis as { __ORDEN_FORMER__?: { left?: unknown[] } | null }).__ORDEN_FORMER__?.left?.length) {
    void formerLeftNotice.ask()
  }
  if (isDesktop && crashAskDue()) {
    void startup.turn('rooms').then(() => crashAsk.ask())
  }
  const view = $derived(views.of(workspace.panes.focusedId))
  const padOver = $derived(viewport.touch && pad.on)
  const writingIn = $derived(padOver ? (pad.view ?? view) : (views.writing ?? view))
  const fabLabel = $derived(hiddenKinds.offers('note') ? 'New note' : 'New tab')
  type SystemMenu = Awaited<ReturnType<typeof systemMenu>>
  let keepsSystemMenu: SystemMenu['keepsSystemMenu'] = () => false
  let macMenuKey: SystemMenu['macMenuKey'] = () => false
  if (currentPlatform() === 'mac') {
    void systemMenu().then((one) => {
      keepsSystemMenu = one.keepsSystemMenu
      macMenuKey = one.macMenuKey
    })
  }
  const canWriteHere = $derived(pageLock.editable(workspace.active?.note))
  const filled = $derived(workspace.panes.fills !== null)
  treeView.shown = Tree
  const bare = $derived(fullscreen.on || alone.on)
  const flush = $derived(bare || filled)
  const built = { left: false, right: false }
  const keptLeft = $derived((built.left ||= workspace.panel !== null || startup.reached('left')))
  const padDocked = $derived(!viewport.touch)
  const rightOpen = $derived(padDocked ? workspace.rightShows !== null : workspace.openOn('right') !== null)
  const leftShut = $derived(viewport.drawer || workspace.openOn('left') === null)
  const rightShut = $derived(viewport.drawer || !rightOpen)
  const docked = $derived(
    viewport.drawer || bare || filled ? 0 : (workspace.panel !== null ? 1 : 0) + (rightOpen ? 1 : 0),
  )
  const keptRight = $derived(
    (built.right ||=
      workspace.rightPanel !== null ||
      (padDocked && pad.on) ||
      (startup.reached('right') && (workspace.nextRight !== null || padDocked))),
  )
  const NOTICE_ROOM = 360
  let panesWide = $state(0)
  const noticesOver = $derived(viewport.drawer || (panesWide > 0 && panesWide < NOTICE_ROOM))
  let palette = $state(false)
  let paletteScreen = $state<{ showCommands(): void; dismiss(): void }>()
  let formatBar = $state<{ follow(view: EditorView): void }>()
  let middle = $state<HTMLElement>()
  $effect(() => {
    if (settings.historyOpen) void historySheet.ask()
    if (iconChoice.target) void iconPicker.ask()
    if (menu.open) void contextMenu.ask()
    if (account.open || account.staying) void signInSheet.ask()
    if (joining.step) void joinSheet.ask()
    if (joining.aside) void joinPending.ask()
    if (viewport.touch && viewport.typing) void formatBarDoor.ask()
    if (palette) void paletteDoor.ask()
    if (prompt.open) void promptSheet.ask()
  })
  onDestroy(start())
  setVimCommands({
    write: saveFront,
    quit: () => void workspace.closeActive(),
    edit: () => {
      palette = true
    },
  })
  const onMac = platform() === 'macos'
  $effect(() => {
    const active = workspace.active
    const facts = active && { shown: active.shown, path: active.path, draft: isDraft(active.note) }
    return whenLoaded(windowDocuments, ({ windowDocument }) => {
      const inWindow = windowDocument(facts, onMac)
      document.title = inWindow.title
      if (isDesktop) void invoke('show_document', { ...inWindow }).catch(() => undefined)
    })
  })
  const support = () => import('./lib/app-support')
  let kit: Awaited<ReturnType<typeof support>> | null = null
  $effect(() => whenLoaded(support, (one) => (kit = one)))
  $effect(() => {
    if (!account.accountToken) return
    return whenLoaded(support, (one) => one.accountSettings.take())
  })
  $effect(() => {
    let stop: (() => void) | null = null
    const off = whenLoaded(support, (one) => (stop = one.hearAccountSettings()))
    return () => {
      off()
      stop?.()
    }
  })
  async function followWhenLanded(current: EditorView) {
    await formatBarDoor.ask()
    await tick()
    formatBar?.follow(current)
  }
  $effect(() => {
    views.onSelection = (current: EditorView) => {
      if (formatBar) formatBar.follow(current)
      else if (!current.state.selection.main.empty) void followWhenLanded(current)
    }
    return () => {
      views.onSelection = null
    }
  })
  $effect(() => {
    if (workspace.restored && workspace.spaces.length && !gate.showing) gate.letGo()
    if (!workspace.restored || workspace.spaces.length) return
    const now = {
      native: isNative,
      plugin: false,
      restored: true,
      spaces: 0,
      restoring: account.restoring,
      signedIn: account.signedIn,
      invited: joining.invitation !== null || joining.step !== null,
      tabs: workspace.tabs.length,
    }
    void firstSpaceDoor().then(({ firstSpace }) => firstSpace.start(now))
  })
  $effect(() => watchTextSize())
  $effect(() => workspace.onePane())
  $effect(() => {
    const who = account.user?.id ?? (account.guest && `guest:${account.guest.id}`)
    if (!who) return
    const held = workspace.spaces.flatMap((space) => {
      const id = sync.remoteIdFor(space.root)
      const remote = id === null ? undefined : account.spaces.find((one) => one.id === id)
      return remote ? [{ root: space.root, remote }] : []
    })
    if (held.length)
      void spaceKept().then(({ adoptKept }) => {
        for (const one of held) void adoptKept(one.root, one.remote, who)
      })
  })
  $effect(() => {
    const [height, panned] = [viewport.height, viewport.panned]
    if (!viewport.typing || !height || panned < 0) return
    const field = document.activeElement
    if (field instanceof HTMLElement && field !== view?.contentDOM) {
      const scroller = view?.contentDOM.contains(field) ? view.scrollDOM : scrollerOf(field)
      if (scroller) showField(field, scroller, height - viewport.covered)
      return
    }
    if (!view) return
    view.dispatch({
      effects: EditorView.scrollIntoView(view.state.selection.main.head, {
        y: 'nearest',
        yMargin: 24,
      }),
    })
  })
  paintCodePalette()
  $effect(() => {
    const panes = workspace.panes.all.filter((pane) => pane.linked)
    const stops = pairs(panes.map((pane) => pane.id))
      .filter(([one, other]) => workspace.twins(one).includes(other))
      .flatMap(([one, other]) => {
        const first = views.of(one)
        const second = views.of(other)
        return first && second ? [linkScroll(scrollEnd(first), scrollEnd(second))] : []
      })
    return () => {
      for (const stop of stops) stop()
    }
  })
  const covered = $derived(!!workspace.panel)
  const coveredRight = $derived(rightOpen)
  $effect(() => (viewport.drawer && covered ? overlays.show(() => workspace.closePanel(), undefined, null) : undefined))
  $effect(() =>
    viewport.drawer && coveredRight ? overlays.show(() => workspace.closeRight(), undefined, null) : undefined,
  )
  $effect(() => closeOnBack(covered && !onPhone, () => workspace.closePanel()))
  $effect(() => closeOnBack(coveredRight, () => workspace.closeRight()))
  $effect(() =>
    closeOnBack(palette, () => {
      palette = false
    }),
  )
  $effect(() => {
    if (paletteWords.words !== null) palette = true
  })
  $effect(() => closeOnBack(menu.open, () => menu.hide()))
  $effect(() => closeOnBack(fullscreen.on, () => void fullscreen.leave()))
  const phoneShell = () => import('./lib/phone/src/api').then((one) => one.loadPhoneShell())
  const screens = new Screens()
  let wasListed = false
  const onPhone = $derived(viewport.device === 'phone')
  $effect(() => {
    if (!onPhone) return
    const tab = workspace.active
    const listed = covered
    screens.seen(tab ? { tab: tab.id, at: tab.at } : null)
    if (listed || wasListed) screens.clear()
    wasListed = listed
  })
  $effect(() => {
    if (onPhone) screens.keep(workspace.tabs.map((one) => one.id))
  })
  function backAScreen() {
    const to = screens.back()
    if (!to) {
      workspace.toggleSidebar()
      return
    }
    if (to.tab === workspace.activeTabId) void workspace.walk(to.at, to.tab)
    else workspace.activate(to.tab)
  }
  const listBehind = $derived(onPhone && !covered && !bare && !alone.on && workspace.spaces.length > 0)
  $effect(() => closeOnBack(listBehind && screens.depth >= 0, backAScreen, true))
  $effect(() => closeOnBack(onPhone && covered && workspace.panel !== 'tree', () => workspace.showPanel('tree')))
  $effect(() => fullscreen.follow())
  $effect(() => {
    const host = middle
    if (!host || !swipeOpens()) return
    let stop: (() => void) | null = null
    const off = whenLoaded(drawerFollowing, (one) => (stop = one.followDrawers(host)))
    return () => {
      off()
      stop?.()
    }
  })
  const syncing = $derived(account.syncable ? `${account.user?.id ?? ''}:${account.user?.syncVersion === 2}` : null)
  $effect(() => {
    if (syncing !== null) {
      untrack(() => {
        sync.start()
        if (account.user) void usage.refresh()
      })
    } else {
      untrack(() => {
        sync.stop()
        rooms.clear()
      })
    }
  })
  $effect(() => rooms.rename(account.name ?? undefined, personFace()))
  $effect(() => {
    const open = account.syncable && startup.reached('rooms') ? workspace.openNotes : []
    rooms.follow(inRooms(open, sync.version === 1 ? (path) => sync.tracked(path) : null))
  })
  $effect(() => {
    rooms.repaint(theme.current)
  })
  if (__DRIVEABLE__) {
    Object.assign(window, {
      ordenApp: {
        account,
        assetUrl,
        arriving,
        busy,
        fullscreen,
        iconChoice,
        overlays,
        pages,
        rooms,
        share,
        sharedWithYou,
        sync,
        updates,
        prompt,
        workspace,
        search,
        settings,
        setup: gate,
        modes,
        choices,
        hiddenKinds,
        shortcuts,
        theme,
        pull,
        viewport,
        links,
        views,
        ...(__ORDEN_APP__ === 'orden'
          ? { terminals: () => import('./lib/terminal/src/api').then((one) => one.sessions()) }
          : {}),
      },
    })
    const withAi = <T,>(load: () => Promise<T>): Promise<Partial<T>> => (__AI__ ? load() : Promise.resolve({}))
    void Promise.all([
      import('./lib/import/src/api').then((one) => one.importingStore()),
      withAi(() => import('./lib/ai-providers/src/api')),
      withAi(rewritingStore),
      import('./lib/sync-client/test/fake-engine.svelte'),
      withAi(() => import('./lib/agents/src/api').then((one) => one.agentStandIn())),
      import('./lib/theme-looks/src/api'),
    ]).then(([{ importing }, { ai }, { rewriting }, sync2, { standIn }, { wallpaper, store }]) => {
      Object.assign((window as unknown as { ordenApp: object }).ordenApp, {
        ...(__ORDEN_APP__ === 'orden'
          ? {
              tasks: () =>
                Promise.all([
                  import('./lib/tasks-model/src/api'),
                  import('./lib/views/src/api').then((one) => one.baseOpening()),
                  import('./lib/rows/src/api'),
                  import('./lib/file-writes/src/api'),
                ]).then(([{ todos }, { openTodos, openBaseFile }, { rows }, { writeFile }]) => ({
                  todos,
                  openTodos,
                  openBaseFile,
                  rows,
                  writeFile,
                })),
              chats: () =>
                Promise.all([
                  import('./lib/chats-client/src/api').then((one) => one.chatStore()),
                  import('./lib/chats-client/src/api').then((one) => one.chatOpening()),
                ]).then(([{ chats }, open]) => ({ chats, ...open })),
              time: () => import('./lib/time/src/api').then(({ time }) => time),
            }
          : {}),
        agents: { standIn },
        ai,
        aiChats: () => chatStore().then(({ chat }) => chat),
        aiVault: () =>
          import('./lib/ai-providers/src/api').then(({ vault, writeKey, readSecret }) => ({
            vault,
            writeKey,
            readSecret,
          })),
        importing,
        rewriting,
        sync2,
        wallpaper,
        themeStore: store,
        ...(__ORDEN_APP__ === 'orden' ? { downloads: () => webDownloads().then((one) => one.downloads) } : {}),
      })
    })
  }
  const fabOver = (kind: TabKind | undefined) =>
    kind === undefined || (TAB_KINDS[kind].fileDocument && !TAB_KINDS[kind].ownBar)
  const fabShown = $derived(
    viewport.touch && !onPhone && !workspace.panel && !viewport.typing && fabOver(workspace.active?.kind),
  )
  $effect(() => {
    paneCorners.draw = corners
    return () => {
      paneCorners.draw = null
    }
  })
  function pairs(ids: string[]): [string, string][] {
    const out: [string, string][] = []
    for (const [at, one] of ids.entries()) {
      for (const other of ids.slice(at + 1)) out.push([one, other])
    }
    return out
  }
  function scrollEnd(current: EditorView): ScrollEnd {
    return {
      top: () => topLine(current),
      show: (position: number) => showLine(current, position),
      onScroll: (run: () => void) => {
        current.scrollDOM.addEventListener('scroll', run, { passive: true })
        return () => current.scrollDOM.removeEventListener('scroll', run)
      },
    }
  }
  function onFieldMenu(event: MouseEvent) {
    const field = viewport.touch ? null : textFieldOf(event.target)
    if (!field) return
    event.preventDefault()
    event.stopPropagation()
    void import('./lib/context-menu/src/api')
      .then((one) => one.loadFieldMenu())
      .then((one) => one.showFieldMenu(event, field))
  }
  function onMouse(event: MouseEvent) {
    if (event.button !== 3 && event.button !== 4) return
    event.preventDefault()
    if (event.button === 3) workspace.goBack()
    else workspace.goForward()
  }
  const shown = new WhenShown(
    (id) => workspace.tabs.find((tab) => tab.id === id),
    (paneId) => views.of(paneId),
  )
  let settling = $state(false)
  function onNote(tab: ShownTab, act: (on: EditorView) => void) {
    if (tab.id !== workspace.activeTabId) workspace.activate(tab.id)
    if (!shown.run(tab, act)) settling = true
  }
  function goto(line: number) {
    const tab = workspace.active
    if (tab && view && !viewShowing(tab, () => view)) {
      onNote(tab, (on) => land(on, line))
      return
    }
    if (view) land(view, line)
  }
  function land(on: EditorView, line: number) {
    workspace.showNote()
    landOnLine(on, line)
    on.focus()
  }
  function moveSectionTo(from: number, to: number) {
    const tab = workspace.panelTab
    if (!tab) return
    onNote(tab, (on) => {
      if (on.state.readOnly) return
      const text = on.state.doc.toString()
      const made = moveSection(text, scanHeadings(text), from, to, on.state.selection.main.head)
      if (!made) return
      on.dispatch({
        changes: made.changes,
        selection: { anchor: made.caret },
        scrollIntoView: true,
        userEvent: 'move.section',
      })
    })
  }
  $effect(() => {
    const asked = workspace.goto
    if (!asked || !view || workspace.active?.path !== asked.path || workspace.active.reading) return
    workspace.goto = null
    requestAnimationFrame(() => goto(asked.line))
  })
  $effect(() => {
    if (!settling) return
    settling = false
    requestAnimationFrame(() => shown.settle())
  })
  const showing = $derived(workspace.showing(workspace.panes.focusedId))
  $effect(() => {
    const current = view
    const reasons = [showing?.id, showing?.kind, showing?.reading, workspace.naming, palette]
    if (!reasons.length) return
    const pane = workspace.panes.focusedId
    const tab = showing
    let stop: (() => void) | null = null
    const arm = (one: NonNullable<typeof kit>) => (stop = one.caretInto(current, tab, pane))
    const off = kit ? undefined : whenLoaded(support, arm)
    if (kit) arm(kit)
    return () => {
      off?.()
      stop?.()
    }
  })
  function sidebarUndo(event: KeyboardEvent) {
    const own = sidebarKey(event, (id) => shortcuts.pressed(id, event))
    if (!own) return
    event.preventDefault()
    event.stopPropagation()
    void (own === 'undo' ? workspace.undoFileAction() : workspace.redoFileAction())
  }
  function onKeydown(event: KeyboardEvent) {
    if (macMenuKey(event)) return
    if (event.key === 'Escape' && overlays.escape(event)) return
    if (event.key === 'Escape' && fullscreen.on) {
      const holder = document.activeElement
      queueMicrotask(() => {
        if (escapeLeaves(event.defaultPrevented, holder)) void fullscreen.leave()
      })
      return
    }
    if (!shortcuts.handle(event, appContext())) shortcuts.writeKey(event)
  }
  const later = new Stops()
  void startup
    .turn('doors')
    .then(doubleTaps)
    .then(({ hear }) => later.keep(hear(appContext)))
  onDestroy(() => later.end())
  async function showCommands() {
    await paletteDoor.ask()
    await tick()
    paletteScreen?.showCommands()
  }
  function appContext(): AppContext {
    return {
      view: writingIn,
      palette: (mode, again) => {
        if (again && palette) paletteScreen?.dismiss()
        else if (mode === 'commands') void showCommands()
        else palette = true
      },
      fullscreen: () => void fullscreen.toggle(workspace.panes),
    }
  }
  if (isDesktop && platform() === 'macos') {
    void startup
      .turn('doors')
      .then(() => import('./lib/native-menu/src/api'))
      .then((one) => one.loadMenuBar())
      .then(({ followMenuBar }) =>
        followMenuBar(() => ({
          view,
          onpalette: () => (palette = true),
          onhistory: () => (settings.historyOpen = true),
          app: appContext(),
        })),
      )
  }
  $effect(() => {
    const status = sync.status
    if (status === 'syncing') said.say('Syncing')
    else if (status === 'error') said.say(sync.lastError ?? 'Sync failed')
    else if (status === 'offline') said.say('Offline')
  })
</script>

<svelte:window
  onkeydown={onKeydown}
  onkeydowncapture={sidebarUndo}
  oncontextmenucapture={(event: MouseEvent) => {
    if (!event.isTrusted || !keepsSystemMenu(event.target, platform())) onFieldMenu(event)
  }}
  oncontextmenu={(event: MouseEvent) => {
    if (!keepsSystemMenu(event.target, platform())) event.preventDefault()
  }}
  onmousedown={onMouse}
  onpointerdowncapture={(event: PointerEvent) => {
    overlays.pressed(event)
    used(event.target)
  }}
  onclickcapture={(event: MouseEvent) => overlays.clicked(event)}
  onblur={() => overlays.away()}
  onpointermove={() => fullscreen.stir()}
  onpointerdown={() => fullscreen.stir()}
/>

<p class="orden-said" role="status" aria-live="polite">{said.words}</p>

<main
  class:full={bare}
  class:flush
  class:fabbed={fabShown && !bare}
  class:tabbed={viewport.device === 'phone' && !!workspace.panel && !bare}
  class:added={onPhone && workspace.panel === 'tree' && hiddenKinds.offers('note') && !viewport.typing && !bare}
  inert={workspace.nothingToShow}
  style:height={pageHeight()}
  style:--panel-room={docked ? 'calc(100vw - var(--panes-floor))' : undefined}
>
  <h1 class="orden-said">{workspace.active?.shown ?? 'Orden'}</h1>

  {#snippet middleArea()}
    <div class="middle" bind:this={middle}>
      {#if !bare && !filled}
        <div
          class="panels"
          data-chrome="start"
          data-theme={chrome.theme}
          inert={viewport.drawer && !workspace.panel}
          class:open={!!workspace.panel}
          class:held={drawer.held}
          class:dragging={drawer.at !== null}
          class:settling={drawer.settle !== null}
          style:transform={drawer.at === null || viewport.narrow
            ? undefined
            : `translateX(${drawer.at - drawer.width}px)`}
          style:--settle={drawer.settle === null ? undefined : `${drawer.settle}ms`}
          ontransitionend={(event) => drawer.arrived(event)}
        >
          {#if keptLeft}
            <Region name="left sidebar">
              <Sidebar ongoto={goto} onmovesection={moveSectionTo} />
            </Region>
          {/if}
        </div>
      {/if}

      {#if alone.on}
        {#await sharedSidebar() then SharedSidebar}
          <SharedSidebar toggle={SidebarToggle} />
        {/await}
      {/if}

      <div
        class="document"
        inert={viewport.narrow && viewport.drawer && !!workspace.panel && !bare}
        class:open={!!workspace.panel}
        class:left-shut={leftShut}
        class:right-shut={rightShut}
        class:held={drawer.held}
        class:dragging={drawer.at !== null}
        class:settling={drawer.settle !== null}
        style:transform={drawer.at === null || !viewport.narrow ? undefined : `translateX(${drawer.at}px)`}
        style:--settle={drawer.settle === null ? undefined : `${drawer.settle}ms`}
        style:--shade={drawer.progress === null ? undefined : 1 - drawer.progress}
        ontransitionend={(event) => drawer.arrived(event)}
      >
        {#if (workspace.panel !== null || rightOpen) && !bare}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
          <div
            class="scrim"
            class:over={rightOpen}
            class:held={drawer.held || rightDrawer.held}
            class:dragging={drawer.at !== null || rightDrawer.at !== null}
            style:opacity={drawer.progress ?? rightDrawer.progress ?? undefined}
            onclick={() => {
              workspace.closePanel()
              workspace.closeRight()
            }}
          ></div>
        {/if}

        {#if !bare}
          {#if filled}
            {#await fillBar() then FillBar}
              <FillBar>{@render bar()}</FillBar>
            {/await}
          {:else}
            {@render bar()}
          {/if}
        {/if}

        <div class="body">
          <div
            class="panes"
            data-panes
            class:under-pad={padOver}
            class:steady={workspace.panes.steady !== null}
            style:--steady={workspace.panes.steady === null ? undefined : `${workspace.panes.steady}px`}
            inert={padOver}
            bind:clientWidth={panesWide}
          >
            <Door open={busy.active || busy.trouble !== null} load={loadProgress}>
              {#snippet children({ default: Progress })}
                <Progress />
              {/snippet}
            </Door>
            {#if !noticesOver}
              {@render notices()}
            {/if}
            <Region name="panes">
              <PaneTree frame={workspace.panes.frame} />
            </Region>
            <Region name="first screen">
              <FirstScreen />
            </Region>
            {#if historySheet.asked}
              {#await historySheet.asked then History}
                <History bind:open={settings.historyOpen} />
              {/await}
            {/if}
          </div>

          {#if !bare && !filled && viewport.touch}
            <Region name="scratchpad column">
              <PadColumn />
            </Region>
          {/if}

          {#if (workspace.right.length || padDocked) && !bare && !filled}
            <div
              class="panels right"
              data-chrome="end"
              data-theme={chrome.theme}
              inert={viewport.drawer && !rightOpen}
              class:open={rightOpen}
              class:held={rightDrawer.held}
              class:dragging={rightDrawer.at !== null}
              class:settling={rightDrawer.settle !== null}
              style:transform={rightDrawer.at === null
                ? undefined
                : `translateX(${rightDrawer.width - rightDrawer.at}px)`}
              style:--settle={rightDrawer.settle === null ? undefined : `${rightDrawer.settle}ms`}
              ontransitionend={(event) => rightDrawer.arrived(event)}
            >
              {#if keptRight}
                <Region name="right sidebar">
                  <Sidebar side="right" ongoto={goto} onmovesection={moveSectionTo} />
                </Region>
              {/if}
            </div>
          {/if}
        </div>

        {#if fullscreen.on && workspace.active?.kind !== 'web'}
          {#await fullscreenWayOut() then WayOut}
            <WayOut />
          {/await}
        {:else if alone.on && account.guest}
          {#await guestCorner() then Corner}
            <Corner />
          {/await}
        {/if}
      </div>
    </div>
  {/snippet}
  {#if onPhone}
    {#await phoneShell() then Shell}
      <Shell.default under={middleArea} />
    {/await}
  {:else}
    {@render middleArea()}
  {/if}

  {#if noticesOver}
    {@render notices()}
  {/if}
</main>

{#snippet corners()}
  {#if hasStatusBar(workspace.active?.kind) && !bare && !filled}
    <Region name="status bar">
      <StatusBar doc={workspace.active?.doc ?? ''} reading={!canWriteHere} vimMode={modes.vimModeOf(view)} />
    </Region>
  {/if}

  {#if fabShown && !bare}
    <button class="fab" aria-label={fabLabel} onclick={writeNew}>
      <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
    </button>
  {/if}
{/snippet}

{#snippet notices()}
  <div class="notices" data-notices data-region="notices" class:over={noticesOver} class:above={tabOverview.open}>
    <Region name="notices">
      {#if usage.warning}
        {#await loadStorageWarning() then { default: StorageWarning }}
          <StorageWarning />
        {/await}
      {/if}
      {#if undoToastNotice.asked}
        {#await undoToastNotice.asked then UndoToast}
          <UndoToast />
        {/await}
      {/if}
      {#if recordingPill.asked}
        {#await recordingPill.asked then RecordingPill}
          <RecordingPill />
        {/await}
      {/if}
      {#if joining.aside && joinPending.asked}
        {#await joinPending.asked then JoinPending}
          <JoinPending />
        {/await}
      {/if}
      {#if keysMovedNotice.asked}
        {#await keysMovedNotice.asked then KeysMoved}
          <KeysMoved />
        {/await}
      {/if}
      {#if outsideNotice.asked}
        {#await outsideNotice.asked then OutsideFolder}
          <OutsideFolder />
        {/await}
      {/if}
      {#if formerLeftNotice.asked}
        {#await formerLeftNotice.asked then FormerLeft}
          <FormerLeft />
        {/await}
      {/if}
      {#if renamed.showing && renameNotice.asked}
        {#await renameNotice.asked then RenameNotice}
          <RenameNotice ongone={() => renamed.dismiss()} />
        {/await}
      {/if}
      {#if updates.ready}
        {#await loadUpdateNotice() then { default: UpdateNotice }}
          <UpdateNotice
            version={updates.ready}
            managed={updates.managed}
            system={updates.system}
            channel={updates.channel}
            ondismiss={() => updates.dismiss()}
          />
        {/await}
      {/if}
      {#if reloading.offered}
        <div class="reload" role="alert">
          <button class="orden-button" onclick={() => location.reload()}>Reload</button>
        </div>
      {/if}
    </Region>
  </div>
{/snippet}

{#snippet bar()}
  <Region name="title bar">
    <Titlebar
      panes={panesWide}
      onback={backAScreen}
      onpalette={() => {
        palette = true
      }}
    />
  </Region>
{/snippet}

<Door open={pull.at > 0 || pull.refreshing || pull.failed} load={loadPullMark}>
  {#snippet children({ default: PullMark })}
    <PullMark />
  {/snippet}
</Door>

{#await loadSizeBadge() then { default: SizeBadge }}
  <SizeBadge />
{/await}

{#if gate.ahead !== null}
  <SetupShell />
{/if}
{#if joining.covering}
  <JoinShell />
{/if}
<Door open={gate.showing} load={loadSetup}>
  {#snippet children(Setup)}
    <Setup.default />
  {/snippet}
</Door>
<Door open={gate.guiding} load={loadGuide}>
  {#snippet children(Guide)}
    <Guide.default />
  {/snippet}
</Door>

{#if paletteDoor.asked}
  {#await paletteDoor.asked then Palette}
    <Palette bind:this={paletteScreen} bind:open={palette} {view} ongoto={goto} />
  {/await}
{/if}
{#if quickAddSheet.asked}
  {#await quickAddSheet.asked then QuickAddSheet}
    <QuickAddSheet />
  {/await}
{/if}
{#if signInSheet.asked}
  {#await signInSheet.asked then SignIn}
    <SignIn />
  {/await}
{/if}
{#if joinSheet.asked}
  {#await joinSheet.asked then JoinSheet}
    <JoinSheet />
  {/await}
{/if}
{#if feedbackSheet.asked}
  {#await feedbackSheet.asked then FeedbackSheet}
    <FeedbackSheet />
  {/await}
{/if}
{#if formatBarDoor.asked}
  {#await formatBarDoor.asked then FormatBar}
    <FormatBar bind:this={formatBar} view={writingIn} context={appContext} />
  {/await}
{/if}
{#if updates.news}
  {#await loadWhatsNew() then { default: WhatsNew }}
    <WhatsNew {...updates.news} onclose={() => (updates.news = null)} />
  {/await}
{/if}
{#if importSheet.asked}
  {#await importSheet.asked then ImportSheet}
    <ImportSheet />
  {/await}
{/if}
{#if exportSheet.asked}
  {#await exportSheet.asked then ExportSheet}
    <ExportSheet />
  {/await}
{/if}
{#if rewriteSheet.asked}
  {#await rewriteSheet.asked then RewriteSheet}
    <RewriteSheet />
  {/await}
{/if}
{#if quickSheet.asked}
  {#await quickSheet.asked then QuickQuestion}
    <QuickQuestion />
  {/await}
{/if}
{#if crashAsk.asked}
  {#await crashAsk.asked then CrashAsk}
    <CrashAsk />
  {/await}
{/if}
{#if promptSheet.asked}
  {#await promptSheet.asked then PromptSheet}
    <PromptSheet />
  {/await}
{/if}
{#if spacePickerDialog.asked}
  {#await spacePickerDialog.asked then SpacePicker}
    <SpacePicker />
  {/await}
{/if}
{#if tabOverviewLayer.asked}
  {#await tabOverviewLayer.asked then Overview}
    <Overview />
  {/await}
{/if}
{#if hostPickerDialog.asked}
  {#await hostPickerDialog.asked then HostPicker}
    <HostPicker />
  {/await}
{/if}
{#if contextMenu.asked}
  {#await contextMenu.asked then ContextMenu}
    <ContextMenu />
  {/await}
{/if}
{#if iconPicker.asked}
  {#await iconPicker.asked then IconPicker}
    <IconPicker />
  {/await}
{/if}
<FirstSync />

<style>
  main {
    --leave-size: 30px;
    display: flex;
    flex-direction: column;
    height: calc(100vh - var(--orden-band, 0px));
    height: calc(100dvh - var(--orden-band, 0px));
    background: var(--shell-ground);
    transition: background var(--dur-slow) var(--ease-out);
  }
  .middle {
    flex: 1;
    min-height: 0;
    display: flex;
    background: var(--chrome-ground);
  }
  .panels {
    display: flex;
    min-height: 0;
  }
  .scrim {
    display: none;
  }
  .document {
    position: relative;
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .body {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
  }
  .panes {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    padding: 0 var(--right-inset, var(--card-inset)) 0 var(--left-inset, var(--card-inset));
    transition: padding var(--dur-base) var(--ease-out);
  }
  .panes.steady {
    clip-path: inset(-100vh var(--right-inset, var(--card-inset)) -100vh -100vw);
  }
  .panes.steady > :global(*) {
    flex: 0 0 var(--steady);
  }
  .document.left-shut {
    --left-inset: 0px;
    --left-edge: 0px;
  }
  .document.right-shut {
    --right-inset: 0px;
    --right-edge: 0px;
  }
  .panes.under-pad {
    visibility: hidden;
  }
  .notices {
    position: absolute;
    inset-inline: 0;
    bottom: 0;
    z-index: var(--z-notice);
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: end;
    gap: var(--space-2);
    pointer-events: none;
  }
  .notices > :global(*) {
    pointer-events: auto;
  }
  :global([data-touch]) .notices {
    grid-template-columns: 1fr;
  }
  .reload {
    grid-column: 2;
    justify-self: center;
  }
  :global([data-touch]) .reload {
    grid-column: 1;
  }
  .notices.over {
    position: fixed;
  }
  .notices.above {
    position: fixed;
    z-index: var(--z-sheet);
  }
  .notices:has(> :global(*)) {
    padding: var(--space-2) max(var(--space-4), var(--inset-right))
      calc(var(--space-3) + max(var(--inset-bottom), var(--tools-bottom, 0px))) max(var(--space-4), var(--inset-left));
  }
  main.tabbed .notices:has(> :global(*)) {
    padding-bottom: calc(var(--space-3) + var(--inset-bottom) + var(--touch-row));
  }
  main.fabbed .notices:has(> :global(*)),
  main.added .notices:has(> :global(*)) {
    padding-inline-end: calc(max(var(--space-4), var(--inset-right)) + var(--touch-row) + var(--space-2));
  }
  main.full .panes {
    padding: var(--inset-top) var(--inset-right) var(--inset-bottom) var(--inset-left);
  }
  main.flush,
  :global([data-touch]) main {
    --card-radius: 0px;
    --card-inset: 0px;
    --card-gap: 1px;
    --card-edge: transparent;
    --card-shadow: none;
    --chrome-seam: var(--line);
  }
  :global([data-touch]) main {
    --leave-size: var(--touch-target);
  }
  .fab {
    position: absolute;
    inset-inline-end: max(var(--space-4), var(--inset-right));
    bottom: calc(var(--space-4) + max(var(--inset-bottom), var(--tools-bottom, 0px)));
    z-index: var(--z-float);
    width: var(--touch-row);
    height: var(--touch-row);
    display: grid;
    place-items: center;
    border: none;
    border-radius: calc(var(--touch-row) * var(--radius-third));
    background: var(--accent);
    color: var(--accent-ink);
    box-shadow: var(--shadow-lg);
    cursor: default;
    transition: transform var(--dur-fast) var(--ease-spring);
  }
  .fab:active {
    transform: scale(0.92);
  }
  .fab svg {
    width: var(--touch-icon);
    height: var(--touch-icon);
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
  }
  :global([data-touch]) .panels {
    padding-inline-start: var(--inset-left);
  }
  :global([data-drawer]) .panels {
    position: fixed;
    inset-block: 0 var(--keyboard, 0px);
    inset-inline: 0 auto;
    z-index: var(--z-drawer);
    transform: translateX(-100%);
    transition:
      transform var(--dur-base) var(--ease-out),
      box-shadow var(--dur-base) var(--ease-out);
    box-shadow: var(--shadow-lg);
    background:
      linear-gradient(var(--side-ground), var(--side-ground)),
      linear-gradient(var(--chrome-ground), var(--chrome-ground)), var(--bg);
  }
  :global([data-drawer]) .panels.open {
    transform: none;
  }
  :global([data-drawer]) .panels.held,
  :global([data-drawer]) .document.held {
    will-change: transform;
  }
  :global([data-drawer]) .scrim.held {
    will-change: opacity;
  }
  :global([data-drawer]) .panels.dragging,
  :global([data-drawer]) .scrim.dragging {
    transition: none;
    animation: none;
  }
  :global([data-drawer]) .panels.settling:not(.dragging) {
    transition: transform var(--settle) cubic-bezier(0.32, 0.72, 0, 1);
  }
  :global([data-drawer]) .scrim {
    display: block;
    position: fixed;
    inset: 0;
    z-index: calc(var(--z-drawer) - 1);
    background: color-mix(in srgb, var(--bg) 62%, transparent);
    animation: scrim-in var(--dur-fast) var(--ease-out);
  }
  @keyframes scrim-in {
    from {
      opacity: 0;
    }
  }
  :global([data-drawer]) .panels.right {
    inset-block: 0;
    inset-inline: auto 0;
    transform: translateX(100%);
  }
  :global([data-drawer]) .panels.right.open {
    transform: none;
  }
  :global([data-drawer][data-narrow]) .panels.right {
    width: min(86%, 20rem);
    z-index: var(--z-drawer);
    box-shadow: var(--shadow-lg);
    transition:
      transform var(--dur-base) var(--ease-out),
      box-shadow var(--dur-base) var(--ease-out);
    transform: translateX(100%);
  }
  :global([data-drawer]) .panels:not(.open, .dragging, .settling),
  :global([data-drawer][data-narrow]) .panels.right:not(.open, .dragging, .settling) {
    box-shadow: none;
  }
  :global([data-drawer][data-narrow]) .panels.right.open {
    transform: none;
  }
  :global([data-drawer]) .panels.right.dragging {
    transition: none;
    animation: none;
  }
  :global([data-drawer]) .panels.right.settling:not(.dragging) {
    transition: transform var(--settle) cubic-bezier(0.32, 0.72, 0, 1);
  }
  :global([data-drawer][data-narrow]) .panels {
    width: 100%;
    z-index: var(--z-raised);
    transform: none;
    box-shadow: none;
    transition: none;
  }
  :global([data-drawer][data-narrow]) .document {
    position: relative;
    z-index: var(--z-lifted);
    background: var(--bg);
    box-shadow: -16px 0 40px rgb(0 0 0 / calc(0.3 * var(--shade)));
    transition:
      transform var(--dur-base) var(--ease-out),
      box-shadow var(--dur-base) var(--ease-out);
    --shade: 1;
  }
  :global([data-drawer][data-narrow]) .document.open {
    transform: translateX(100%);
    --shade: 0;
  }
  :global([data-drawer][data-narrow]) .document.dragging {
    transition: none;
  }
  :global([data-drawer][data-narrow]) .document.settling:not(.dragging) {
    transition:
      transform var(--settle) cubic-bezier(0.32, 0.72, 0, 1),
      box-shadow var(--settle) cubic-bezier(0.32, 0.72, 0, 1);
  }
  :global([data-drawer][data-narrow]) .scrim:not(.over) {
    display: none;
  }
</style>
