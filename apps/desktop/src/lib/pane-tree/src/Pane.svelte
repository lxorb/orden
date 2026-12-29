<script module lang="ts">
  const editorMenu = onceLoaded(() => import('../../editor-menu/src/api'))
</script>

<script lang="ts">
  import {
    type EditorView,
    type FindAsk,
    type FindSpec,
    findReady,
    findTally,
    type FindTally,
    findNext as findNextMatch,
    findPrevious as findPreviousMatch,
    markMatches,
    NO_FIND,
    NO_TALLY,
    replaceEverywhere,
    replaceHere,
    selectEveryMatch,
    setFind,
  } from '@orden/editor'
  import { type Component, untrack } from 'svelte'
  import { SvelteMap } from 'svelte/reactivity'
  import {
    Door,
    dragged,
    dropOver,
    frontTakes,
    isTreeDrag,
    whileHere,
    viewport,
    paneCorners,
    reloading,
    Unloaded,
  } from '../../ui-kit/src/api'
  import { alone, landingOver, tabOverview, workspace, pull } from '../../workspace/src/api'
  import { isWordsTab, type Tab, type WordsTab } from '../../documents/src/api'
  import {
    type Pane,
    panesIn,
    paneToward,
    topRow,
    EDGE,
    inside,
    keepsScroll,
    scrollKeyOf,
    views,
  } from '../../panes/src/api'
  import { HEADED_KINDS, TAB_KINDS } from '../../tab-kinds/src/api'
  import { isDesktop, log, tabRoom } from '../../platform/src/api'
  import { placeOf, sharedWithYou } from '../../sharing/src/api'
  import Editor from './Editor.svelte'
  import Shown from './Shown.svelte'
  import { Handoff, Parked } from './editor-states'
  import { headOf } from './head-mount'
  import { keptAway } from '../../away/src/api'
  import { chrome } from '../../theme/src/api'
  import { without } from '../../graph/src/api'
  import { links } from '../../link-index/src/api'
  import { rooms, working } from '../../collab/src/api'
  import { commandRowsLoaded, HERE, onceLoaded, type OpenHow, pressLoaded, webPages } from '@orden/contracts'
  import {
    drawnAs,
    emptySurface,
    findBar,
    lockScreen,
    noteHead,
    sharedFolder,
    type SurfaceProps,
    tabSurfaces,
  } from '../../surfaces/src/api'
  import { pageLock } from '../../page-lock/src/api'
  import { noteBehind, protection } from '../../protect/src/api'
  import { flushFirst, Tabs } from '../../tab-strip/src/api'

  const { pane }: { pane: Pane } = $props()
  const here = whileHere()
  const inUse = $derived(workspace.panes.focusedId === pane.id)
  const tab = $derived(workspace.showing(pane.id))
  const scrollKept = $derived(scrollKeyOf(tab, workspace.windowSlot))
  const behind = $derived(tab ? noteBehind(tab) : null)
  const locked = $derived(protection.locked(behind))
  const attachments = $derived(workspace.graphSettings.here.attachments)
  const picture = $derived.by(() => without(links.pictureOf(attachments), workspace.leftOut))
  const headed = $derived(!!tab?.path && !locked && HEADED_KINDS.has(tab.kind))
  const held = $derived(workspace.heldIn(pane.id).filter((one) => one === tab || !one.unloaded))
  $effect(() => {
    if (tab?.unloaded) tab.unloaded = false
  })
  const stripped = $derived(
    workspace.panes.count > 1 &&
      !workspace.panes.fills &&
      !alone.on &&
      !panesIn(topRow(workspace.panes.frame)).some((one) => one.id === pane.id),
  )
  const flush = $derived(flushFirst(pane.id))
  const atLeft = $derived(!paneToward(workspace.panes.frame, pane.id, 'left'))
  const atRight = $derived(!paneToward(workspace.panes.frame, pane.id, 'right'))
  const atFoot = $derived(!paneToward(workspace.panes.frame, pane.id, 'down'))
  const holdsPage = $derived(isDesktop && tab?.kind === 'web')
  const ownSurface = $derived(!!tab && (TAB_KINDS[tab.kind].takesDrops || holdsPage))
  const writing = $derived(!!tab && TAB_KINDS[tab.kind].editor && !tab.reading && !locked)
  const columns = $derived(
    pane.stacked && !viewport.touch
      ? workspace
          .tabsIn(pane.id)
          .filter(isWordsTab)
          .filter((one) => !one.reading && !protection.locked(one.path))
      : [],
  )
  const stacking = $derived(columns.length > 1 && columns.some((one) => one.id === tab?.id))
  const KEPT = 6
  const emptyFolder = (one: Tab) =>
    !!one.note.shared && !one.note.drawn.trim() && (sharedWithYou.trees[one.note.shared]?.notes.length ?? 0) > 1
  const inEditor = (one: Tab): one is WordsTab =>
    isWordsTab(one) && !one.reading && !protection.locked(noteBehind(one)) && !emptyFolder(one)
  const keepsAlive = (one: Tab) => !one.coming && !protection.locked(noteBehind(one))
  const handoff = new Handoff()
  const parked = new Parked<WordsTab>((one) => untrack(() => one.paneId === pane.id && workspace.tabs.includes(one)))
  const shownKept = $derived(tab && !stacking && keepsAlive(tab) ? tab.id : null)
  const coming = $derived(tab?.kind === 'web' && webPages().of(tab.id).coming)
  let turn = { now: null as string | null, before: null as string | null }
  const stays = $derived.by(() => {
    if (turn.now !== shownKept) turn = { now: shownKept, before: turn.now }
    if (!coming) turn.before = null
    return turn.before
  })
  let recent: Tab[] = []
  const kept = $derived.by(() => {
    const able = stacking ? [] : held.filter(keepsAlive)
    const last = able.filter((one) => one.id === shownKept)
    recent = [...last, ...recent.filter((one) => able.includes(one) && !last.includes(one))]
    return recent.slice(0, KEPT).sort((one, other) => (one.id < other.id ? -1 : 1))
  })
  $effect(() => {
    parked.keepOnly(held.filter(isWordsTab))
  })
  $effect(() => () => parked.shut())
  const keptNotes = $derived(kept.filter(inEditor))
  const keptOwn = $derived(kept.filter((one) => !inEditor(one)))
  const keptViews = new SvelteMap<string, EditorView>()
  const keepsMiddle = $derived(ownSurface || (writing && pageLock.editable(tab?.note)))
  const edged = $derived(keepsMiddle ? '' : undefined)
  const columnViews = new SvelteMap<string, EditorView>()
  const view = $derived(
    stacking ? columnViews.get(pane.activeTabId ?? '') : shownKept === null ? undefined : keptViews.get(shownKept),
  )
  function headFailed(error: unknown) {
    log('error', `note head failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`)
  }
  function takeColumn(id: string) {
    if (id === pane.activeTabId && inUse) return
    workspace.focusPane(pane.id)
    workspace.activate(id)
  }
  type FindFlags = Pick<FindSpec, 'caseSensitive' | 'regexp' | 'wholeWord'>
  const place = $derived(writing && view && tab ? { view, note: tab.note } : null)
  let findingIn = $state.raw<{ place: object | null } | null>(null)
  const finding = $derived(place !== null && findingIn?.place === place)
  let replacing = $state(false)
  let spec = $state<FindSpec>(NO_FIND)
  let tally = $state<FindTally>(NO_TALLY)
  const canReplace = $derived(!!tab && !tab.reading && pageLock.editable(tab.note) && !!view)
  async function look(next: FindSpec) {
    spec = next
    const asked = view
    if (!asked) return
    await setFind(asked, next)
    if (asked === view) tally = findTally(asked.state)
  }
  function tallySlow(slowed: EditorView) {
    if (slowed === view) tally = findTally(slowed.state)
  }
  function openFinding(ask: FindAsk) {
    replacing = ask.replace
    void look(ask.seed ? { ...spec, query: spec.regexp ? ask.pattern : ask.seed } : spec)
    findingIn = { place }
  }
  function shutFinding() {
    findingIn = null
  }
  let hadBar = false
  $effect(() => {
    if (!finding && hadBar) frontTakes(view)
    hadBar = finding
    return finding && view ? markMatches(view) : undefined
  })
  async function amongMatches(act: (on: EditorView) => unknown) {
    const asked = view
    if (!asked) return
    const found = await findReady(asked)
    if (asked !== view) return
    if (found) act(asked)
    tally = findTally(asked.state)
  }
  $effect(() => {
    const current = view
    if (!current) return
    return pull.follow(current.scrollDOM)
  })
  $effect(() => {
    const current = view
    if (!current) return
    views.put(pane.id, current)
    return () => views.forget(pane.id)
  })
  function showMenu(event: MouseEvent, on: EditorView | undefined, { note }: Tab) {
    event.preventDefault()
    event.stopPropagation()
    void here(Promise.all([pressLoaded(editorMenu), commandRowsLoaded()])).then(([{ showEditorMenu }]) =>
      showEditorMenu(event, on, placeOf(note)),
    )
  }
  function landingOf(event: DragEvent & { currentTarget: HTMLElement }) {
    if (!isTreeDrag(event.dataTransfer)) return null
    const at = landingOver(event.currentTarget, event, workspace.panes.dragging?.tabId ?? null)
    return keepsMiddle && at?.zone === 'middle' ? null : at
  }
  function over(event: DragEvent & { currentTarget: HTMLElement }) {
    const at = landingOf(event)
    if (!at) {
      if (landing?.paneId === pane.id) workspace.panes.land(null)
      return
    }
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    workspace.panes.land(at)
  }
  function drop(event: DragEvent & { currentTarget: HTMLElement }) {
    const landing = landingOf(event)
    if (!landing) return
    event.preventDefault()
    const paths = dragged(event.dataTransfer)
    workspace.panes.dropped()
    if (paths.length) void workspace.dropNotes(paths, landing)
  }
  const landing = $derived(workspace.panes.landing)
  const zone = $derived(landing?.kind === 'pane' && landing.paneId === pane.id ? landing.zone : undefined)
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="pane"
  class:lifted={tabOverview.lifted.includes(pane.id)}
  class:straight={!stripped && flush}
  class:stripped
  class:flush
  class:at-left={atLeft}
  class:at-right={atRight}
  class:at-foot={atFoot}
  data-pane={pane.id}
  onpointerdowncapture={() => workspace.focusPane(pane.id)}
  use:dropOver={over}
  use:keepsScroll={scrollKept}
  ondragleave={(event) => {
    const box = event.currentTarget.getBoundingClientRect()
    if (landing?.paneId !== pane.id || inside(box, event.clientX, event.clientY)) return

    workspace.panes.land(null)
  }}
  ondrop={drop}
>
  {#if stripped}
    <div class="head" data-chrome="top" data-theme={chrome.theme}>
      <Tabs paneId={pane.id} />
    </div>
  {/if}

  <div class="card" use:working={() => (inUse && tab ? tab.note.key : null)}>
    <Door open={finding} load={() => findBar()} loud>
      {#snippet children(FindBar)}
        <FindBar
          asked={findingIn}
          query={spec.query}
          count={tally.count}
          current={tally.current}
          capped={tally.capped}
          slow={tally.slow ?? false}
          flags={spec}
          onflags={(flags: FindFlags) => void look({ ...spec, ...flags })}
          {replacing}
          replacement={spec.replace}
          onreplacing={(open: boolean) => {
            replacing = open
          }}
          onreplacement={(typed: string) => void look({ ...spec, replace: typed })}
          onreplace={canReplace ? () => void amongMatches(replaceHere) : undefined}
          onreplaceall={canReplace ? () => void amongMatches(replaceEverywhere) : undefined}
          onstep={(by: number) => void amongMatches(by < 0 ? findPreviousMatch : findNextMatch)}
          onselectall={() => void amongMatches((on) => selectEveryMatch(on) && shutFinding())}
          onclose={shutFinding}
          onquery={(typed: string) => void look({ ...spec, query: typed })}
        />
      {/snippet}
    </Door>

    <svelte:boundary onerror={headFailed}>
      <Door open={headed && !stacking} load={() => noteHead()}>
        {#snippet children(NoteHead)}
          <NoteHead paneId={pane.id} path={tab?.path ?? ''} kind={tab?.kind ?? ''} />
        {/snippet}
      </Door>
    </svelte:boundary>

    {#key tab?.id}
      <svelte:boundary failed={unreachable}>
        {#if tab && behind && locked}
          {#await lockScreen() then LockScreen}
            <LockScreen path={behind} focused={inUse} />
          {:catch}
            <Unloaded />
          {/await}
        {:else if tab?.note.waits === 'folder'}
          <Unloaded onretry={() => void workspace.lookAgain()} />
        {:else if tab?.coming}
          <div class="coming" role="status">
            {keptAway.offline && tab.path !== null && keptAway.at(tab.path) !== null
              ? 'Not on this device. It opens once you are online again.'
              : 'Loading…'}
          </div>
        {:else if stacking}
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div class="stack" data-region="editor">
            {#each columns as one (one.id)}
              <section
                class="column"
                class:is-active={one.id === pane.activeTabId}
                onfocusin={() => takeColumn(one.id)}
              >
                <button
                  class="spine"
                  title={one.shown}
                  aria-label={one.shown}
                  aria-pressed={one.id === pane.activeTabId}
                  onclick={() => workspace.activate(one.id)}
                >
                  <span class="orden-row-label" dir="auto">{one.shown}</span>
                </button>
                <div class="sheet" oncontextmenu={(event: MouseEvent) => showMenu(event, columnViews.get(one.id), one)}>
                  {@render editor(one, columnViews, true, one.id === pane.activeTabId)}
                </div>
              </section>
            {/each}
          </div>
        {:else if !tab && workspace.restored && workspace.sets.coming}
          <div class="coming" role="status">Loading…</div>
        {:else if !tab}
          {#await emptySurface() then NewHere}
            <NewHere paneId={pane.id} />
          {:catch}
            <Unloaded />
          {/await}
        {/if}
      </svelte:boundary>
    {/key}
    {#each keptNotes as one (one.id)}
      {@const here = one.id === shownKept}
      {@const seen = here || one.id === stays}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class:editor={seen}
        class:stays={one.id === stays}
        class:kept={!seen}
        hidden={!seen}
        inert={one.id === stays}
        data-kept={one.id}
        data-region={here ? 'editor' : undefined}
        oncontextmenu={(event: MouseEvent) => showMenu(event, keptViews.get(one.id), one)}
      >
        <svelte:boundary failed={unreachable}>
          {@render editor(one, keptViews, seen, here)}
        </svelte:boundary>
      </div>
    {/each}

    {#each keptOwn as one (one.id)}
      {@const here = one.id === shownKept}
      {@const seen = here || one.id === stays}
      <div
        class:front={seen}
        class:stays={one.id === stays}
        class:kept={!seen}
        hidden={!seen}
        inert={!here}
        data-kept={one.id}
        {@attach (node: Element) => tabRoom(node, () => here)}
      >
        <svelte:boundary failed={unreachable}>
          <Shown shown={seen}>{@render own(one, here)}</Shown>
        </svelte:boundary>
      </div>
    {/each}

    {#if paneCorners.draw && inUse && !holdsPage}
      {@render paneCorners.draw()}
    {/if}
  </div>

  {#if workspace.panes.dragging}
    <div class="zones" class:sides={keepsMiddle} style:--band="{EDGE * 100}%">
      <div class="zone whole" class:lit={zone === 'middle'}></div>
      <div class="zone left" class:lit={zone === 'left'} data-covers={edged}></div>
      <div class="zone right" class:lit={zone === 'right'} data-covers={edged}></div>
      <div class="zone up" class:lit={zone === 'top'} data-covers={edged}></div>
      <div class="zone down" class:lit={zone === 'bottom'} data-covers={edged}></div>
    </div>
  {/if}
</div>

{#snippet surface(load: () => Promise<Component<SurfaceProps>>, one: Tab, here: boolean)}
  {#await load() then Surface}
    <Surface tab={one} focused={here && inUse} shown={here} />
  {:catch}
    <Unloaded />
  {/await}
{/snippet}

{#snippet own(one: Tab, here: boolean)}
  {@const as = drawnAs(one)}
  {#if emptyFolder(one)}
    {@render surface(sharedFolder, one, here)}
  {:else if as === 'graph'}
    {#await tabSurfaces.graph() then Graph}
      <Graph
        graph={picture}
        whole
        space={links.rootOf()}
        current={workspace.relativeNote}
        focused={here && inUse}
        onopen={(path: string, how: OpenHow) => workspace.openRelative(path, how, HERE)}
        onescape={() => void workspace.closeAsking(one.id)}
      />
    {:catch}
      <Unloaded />
    {/await}
  {:else if as === 'chat'}
    {#await tabSurfaces.chat() then ChatPanel}
      <ChatPanel wide tab={one} />
    {:catch}
      <Unloaded />
    {/await}
  {:else if as === 'reading'}
    {#await tabSurfaces.reading() then Reading}
      <Reading tab={one} focused={here && inUse} head={headOf} />
    {:catch}
      <Unloaded />
    {/await}
  {:else if as === 'todos'}
    {#await tabSurfaces.todos() then TodosBoard}
      <TodosBoard />
    {:catch}
      <Unloaded />
    {/await}
  {:else if as === 'settings'}
    {#await tabSurfaces.settings() then SettingsPanel}
      <SettingsPanel />
    {:catch}
      <Unloaded />
    {/await}
  {:else if as}
    {@render surface(tabSurfaces[as], one, here)}
  {/if}
{/snippet}

{#snippet editor(one: WordsTab, into: SvelteMap<string, EditorView>, shown: boolean, front: boolean)}
  <Editor
    tab={one}
    {shown}
    focused={front && inUse}
    {parked}
    {handoff}
    onview={(made: EditorView | undefined) => (made ? into.set(one.id, made) : into.delete(one.id))}
    onselection={(current: EditorView) => {
      views.moved(current)
      rooms.moved(current)
    }}
    onfind={openFinding}
    onfindslow={tallySlow}
  />
{/snippet}

{#snippet unreachable()}
  <div class="coming" role="alert">
    <button class="orden-button" onclick={() => void reloading.leave()}>Reload</button>
  </div>
{/snippet}

<style>
  .pane {
    --head-room: 0px;
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--content-ground, var(--bg));
    border-radius: var(--card-radius);
    overflow: clip;
    box-shadow:
      var(--card-shadow),
      0 0 0 1px var(--card-edge);
  }
  .pane:focus {
    outline: none;
  }
  .pane.at-left {
    border-top-left-radius: var(--left-edge, var(--card-radius));
    border-bottom-left-radius: var(--left-edge, var(--card-radius));
  }
  .pane.at-right {
    border-top-right-radius: var(--right-edge, var(--card-radius));
    border-bottom-right-radius: var(--right-edge, var(--card-radius));
  }
  .pane.at-foot {
    border-bottom-left-radius: 0;
    border-bottom-right-radius: 0;
  }
  .pane.straight {
    border-start-start-radius: 0;
  }
  .card {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    border-radius: inherit;
  }
  .pane:has(> .card > :global(.here)) {
    background: var(--empty-ground, var(--bg));
  }
  .pane.stripped,
  .pane.stripped:has(> .card > :global(.here)) {
    background: none;
    box-shadow: none;
    overflow: visible;
  }
  .pane.stripped > .card {
    overflow: clip;
    background: var(--content-ground, var(--bg));
    box-shadow:
      var(--card-shadow),
      0 0 0 1px var(--card-edge);
  }
  .pane.stripped > .head {
    border-top-left-radius: inherit;
    border-top-right-radius: inherit;
  }
  .pane.stripped.flush > .card {
    border-start-start-radius: 0;
  }
  .pane.stripped > .card:has(> :global(.here)) {
    background: var(--empty-ground, var(--bg));
  }
  .pane.lifted,
  .pane.lifted:has(> .card > :global(.here)),
  .pane.lifted > .card {
    background: none;
    box-shadow: none;
  }
  .pane.lifted > :global(:not(.head)) {
    opacity: 0;
  }
  :global(html[data-overview]) .pane:has(> .card > :global(.here)) {
    opacity: calc(1 - var(--overview-open, 1));
    pointer-events: none;
  }
  .head {
    position: relative;
    z-index: var(--z-tools);
    display: flex;
    align-items: stretch;
    flex: none;
    height: var(--titlebar-height);
    background: var(--tab-frame);
    overflow-x: clip;
  }
  .editor,
  .front,
  .stack,
  .sheet {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
  }
  .kept {
    display: none;
  }
  .stays {
    position: absolute;
    inset: 0;
  }
  .card:has(> .stays) > .front:not(.stays) {
    z-index: var(--z-raised);
  }
  .front {
    flex-direction: column;
  }
  .stack {
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
  }
  .stack::-webkit-scrollbar {
    display: none;
  }
  .column {
    position: relative;
    flex: 1 0 var(--stack-column);
    min-width: 0;
    display: flex;
    border-inline-start: 1px solid var(--line);
    transition: flex-basis var(--dur-base) var(--ease-out);
  }
  .column:first-child {
    border-inline-start: 0;
  }
  .column.is-active {
    flex-basis: var(--stack-column-wide);
  }
  .spine {
    position: sticky;
    inset-inline-start: 0;
    z-index: var(--z-raised);
    flex: none;
    width: var(--titlebar-height);
    border: 0;
    padding: var(--space-3) 0;
    background: var(--surface);
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    cursor: pointer;
    text-align: start;
    transition:
      background var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  .spine .orden-row-label {
    display: block;
    max-height: 100%;
    writing-mode: vertical-rl;
    text-orientation: mixed;
  }
  @media (hover: hover) {
    .spine:hover {
      color: var(--text);
    }
  }
  .column.is-active .spine {
    background: var(--content-ground, var(--bg));
    color: var(--text-strong);
  }
  .coming {
    flex: 1;
    display: grid;
    place-items: center;
    min-height: 0;
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    user-select: none;
    -webkit-user-select: none;
  }
  .zones {
    position: absolute;
    inset: 0;
    z-index: var(--z-grip);
    pointer-events: none;
    border-radius: inherit;
    overflow: clip;
  }
  .zones.sides .zone.whole {
    pointer-events: none;
  }
  .zone {
    position: absolute;
    pointer-events: auto;
    background: var(--accent-soft);
    border: 1px solid transparent;
    opacity: 0;
    transition:
      opacity var(--dur-fast) var(--ease-out),
      inset var(--dur-base) var(--ease-out);
  }
  .zone.lit {
    opacity: 1;
    border-color: var(--accent-line);
  }
  .zone.whole {
    inset: 0;
  }
  .zone.left {
    inset: 0 auto 0 0;
    width: var(--band);
  }
  .zone.right {
    inset: 0 0 0 auto;
    width: var(--band);
  }
  .zone.up {
    inset: 0 0 auto 0;
    height: var(--band);
  }
  .zone.down {
    inset: auto 0 0 0;
    height: var(--band);
  }
</style>
