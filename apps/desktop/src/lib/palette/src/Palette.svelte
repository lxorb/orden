<script lang="ts">
  import { tick, untrack } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import ChevronRight from 'lucide/dist/esm/icons/chevron-right.mjs'
  import FilePlus from 'lucide/dist/esm/icons/file-plus.mjs'
  import Server from 'lucide/dist/esm/icons/server.mjs'
  import { type PaletteHost, paletteKind, webPages } from '@orden/contracts'
  import type { EditorView } from '@orden/editor'
  import { visitKey } from '@orden/scan/visits'
  import { paletteCommands } from '../../commands/src/api'
  import { isDraft, scanHeadings } from '../../documents/src/api'
  import { hiddenKinds } from '../../gates/src/api'
  import { Icon } from '../../glyphs/src/api'
  import { Caps } from '../../keytip/src/api'
  import { links } from '../../link-index/src/api'
  import { FileMark, SpaceMark, TabMark } from '../../marks/src/api'
  import { Mascot } from '../../mascot/src/api'
  import { frecency, MOST_PLACES, pieces, ranked } from '../../matching/src/api'
  import { pageLock } from '../../page-lock/src/api'
  import { fade, isDesktop, LAYER, relativeTo, samePath, scale } from '../../platform/src/api'
  import { canWriteAt } from '../../sharing/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { theme } from '../../theme/src/api'
  import { trap } from '../../ui-controls/src/api'
  import {
    GRAPH_MARK,
    layer,
    Lit,
    OUTLINE_MARK,
    recentFirst,
    scrollbar,
    SEARCH_MARK,
    UnsavedDot,
    viewport,
  } from '../../ui-kit/src/api'
  import { middleOpens, paletteWords, workspace } from '../../workspace/src/api'
  import { browse, RECENT } from './browse'
  import { choose, lookOf } from './choose'
  import { candidates, headingCandidates, type OpenTab, resting, type Row, type World } from './kinds'
  import { lineAsked, modeOf, scope } from './mode'
  import { makeable, withOffers } from './offers'
  import { wholeRows } from './whole-rows'

  /* eslint-disable prefer-const -- `open` is bindable, and a $props() pattern cannot be split */
  let {
    open = $bindable(false),
    view,
    ongoto,
  }: {
    open?: boolean
    view?: EditorView | undefined
    ongoto?: (line: number) => void
  } = $props()
  /* eslint-enable prefer-const */
  let query = $state('')
  let input = $state<HTMLInputElement>()
  const { mode, term } = $derived(modeOf(query))
  const browses = $derived(!viewport.touch)
  const visits = paletteKind('visits')
  let forgotten = $state(0)
  const commands = $derived(open ? paletteCommands(view) : [])
  const spaced = $derived(workspace.shownSpaces.length > 1)
  const onlyHere = $derived(spaced && scope.value === 'here')
  const marksSpaces = $derived(spaced && !onlyHere)
  function flipScope() {
    scope.change((now) => (now === 'all' ? 'here' : 'all'))
    input?.focus()
  }
  const tabs = $derived(
    workspace.shownTabs.flatMap((tab): OpenTab[] => {
      const space = workspace.spaceOfTab(tab)
      if (onlyHere && space !== workspace.activeSpaceId) return []
      const url = tab.kind === 'web' ? visitKey(webPages().of(tab.id).url ?? '') : null
      return [{ id: tab.id, kind: tab.kind, path: tab.path, shown: tab.shown, url, space }]
    }),
  )
  const root = $derived(workspace.activeSpace?.root ?? '')
  $effect(() => {
    if (open && marksSpaces) untrack(() => workspace.spaceFiles.want())
  })
  let hosts = $state.raw<readonly PaletteHost[]>([])
  $effect(() => {
    if (!open || !isDesktop) return
    void paletteKind('hosts')
      .list()
      .then((list) => (hosts = list))
  })
  const world = $derived.by((): World | null => {
    if (!open) return null
    follows(forgotten)
    return {
      root,
      files: workspace.shownFiles,
      tabs,
      active: workspace.activeTabId,
      focused: workspace.active?.kind ?? null,
      recent: workspace.recent,
      bookmarks: workspace.bookmarks.list,
      commands,
      pages: browses ? visits.list() : [],
      settings: paletteKind('settings').rows(view),
      hosts,
      worth: (key) => frecency.worth(key),
      now: Date.now(),
      addressOf: (path) => links.shortcutOf(path),
      elsewhere: marksSpaces
        ? workspace.spaceFiles.all
            .filter((one) => one.space.id !== workspace.activeSpaceId)
            .map((one) => ({ root: one.space.root, files: one.files }))
        : [],
    }
  })
  const all = $derived(world ? candidates(world) : [])
  const archived = $derived(new Set(all.filter(({ item }) => item.kind === 'note' && isArchived(item.path))))
  const offered = $derived(
    all.filter((one) => !archived.has(one) || one.item.label.toLowerCase() === term.toLowerCase()),
  )
  function isArchived(path: string): boolean {
    const holding = workspace.rootHolding(path)
    return holding !== null && workspace.archive.coverIn(holding, path) !== null
  }
  const writing = $derived(workspace.active?.kind === 'note' ? view : undefined)
  const wantsHeadings = $derived(mode === 'headings' || (mode === 'everything' && term.length >= 3))
  const headings = $derived(
    headingCandidates(
      open && wantsHeadings && writing ? scanHeadings(writing.state.doc.toString()) : [],
      mode === 'headings',
    ),
  )
  const taken = $derived(new Set(workspace.files.map((one) => relativeTo(root, one.path).toLowerCase())))
  const makes = $derived(
    mode === 'everything' && root && hiddenKinds.offers('note') && canWriteAt(root) ? makeable(term, taken) : null,
  )
  const results = $derived.by((): Row[] => {
    if (!world) return []
    if (mode === 'commands') {
      const list = all.filter((one) => one.kind === 'command')
      return ranked(
        term,
        term ? list : recentFirst(list, frecency.latest('command:', 8), (one) => one.key ?? ''),
        term ? undefined : Infinity,
      )
    }
    if (mode === 'hosts') {
      const found = ranked(
        term,
        all.filter((one) => one.kind === 'host'),
        Infinity,
      )
      const offer = paletteKind('hosts').wanted(term)
      if (!offer) return found
      return [...found, { name: 'connect', key: null, kind: 'connect', label: offer.said, wanted: offer.wanted }]
    }
    if (mode === 'headings') return ranked(term, headings, MOST_PLACES)
    if (mode === 'line') {
      const line = writing ? lineAsked(term, writing.state.doc.lines) : null
      if (line === null || !writing) return []
      const label = writing.state.doc.line(line + 1).text.trim()
      return [{ name: 'place', key: null, kind: 'place', label, line, hint: String(line + 1) }]
    }
    return term
      ? withOffers(ranked(term, [...offered, ...headings]), term, browses, makes)
      : browse(
          resting(offered, world, (key) => frecency.last(key), RECENT),
          commands,
        )
  })
  const lit = new Lit(
    () => results,
    (row) => row.name,
  )
  function fromOf(row: Row) {
    if (!marksSpaces) return null
    const { active, spaces } = workspace
    const at = row.path === undefined ? null : workspace.rootHolding(row.path)
    if (at !== null) return spaces.find((one) => samePath(one.root, at)) ?? null
    const id =
      row.kind === 'tab' ? row.tab.space : row.kind === 'place' && active ? workspace.spaceOf(active.note) : null
    return spaces.find((one) => one.id === id) ?? null
  }
  function whereOf(row: Row): string | null | undefined {
    const plain = row.shared === false && (!term || pieces(row.label, term).some((one) => one.hit))
    return plain ? null : row.where
  }
  function drawnOf(row: Row): string | null {
    if (row.kind === 'place') return OUTLINE_MARK
    if (row.kind !== 'bookmark' || row.file) return null
    return row.mark.kind === 'graph' ? GRAPH_MARK : SEARCH_MARK
  }
  const dimmed = (row: Row) => row.kind === 'command' && row.command.disabled === true
  const follows = (..._values: unknown[]) => undefined
  const listing = $derived(open && results.length > 0)
  $effect(() => {
    follows(term, mode, scope.value, listing)
    untrack(() => lit.set(0))
  })
  $effect(() => {
    if (open) input?.focus()
  })
  $effect(() => {
    const words = paletteWords.words
    if (!open || words === null) return
    untrack(() => {
      query = words
      paletteWords.words = null
      void tick().then(() => input?.setSelectionRange(words.length, words.length))
    })
  })
  let list = $state<HTMLElement>()
  $effect(() => {
    follows(lit.at)
    list?.querySelector('.orden-row.is-lit')?.scrollIntoView({ block: 'nearest' })
  })
  let trying = false
  $effect(() => {
    const row = open ? lit.row : undefined
    untrack(() => {
      const look = lookOf(row, theme.kept)
      if (!look && !trying) return
      trying = look !== null
      const { id, scheme, accent } = look ?? theme.kept
      theme.preview(id, scheme, accent)
    })
  })
  const opensTab = (row: Row) =>
    ['note', 'tab', 'page', 'address'].includes(row.kind) ||
    (row.kind === 'bookmark' && (row.mark.kind === 'heading' || row.mark.kind === 'block'))
  function pick(row: Row, press?: KeyboardEvent | MouseEvent) {
    const chosen = choose(row, press, term, ongoto)
    if (chosen === 'nothing') return
    if (row.key && row.kind !== 'note') frecency.use(row.key)
    if (chosen === 'close') dismiss()
  }
  function forget(row: Row, key: string) {
    frecency.forget(key)
    const path = row.kind === 'note' ? row.path : row.kind === 'tab' && row.tab.path
    if (path) workspace.device.unremember(path)
    if (row.kind === 'page') visits.forget(row.url)
    forgotten++
  }
  export async function showCommands() {
    if (!query.startsWith('>')) query = `>${query}`
    open = true
    await tick()
    input?.focus()
    input?.setSelectionRange(query.length, query.length)
  }
  function dismiss() {
    open = false
    query = ''
  }
  $effect(() => layer(open, dismiss))
  function act(event: KeyboardEvent): (() => unknown) | undefined {
    const { key, ctrlKey, metaKey, shiftKey, altKey } = event
    const { row } = lit
    if (shortcuts.pressed('palette.scope', event)) return () => spaced && flipScope()
    if (key === 'ArrowDown' || (key === 'n' && ctrlKey)) return () => lit.step('ArrowDown')
    if (key === 'ArrowUp' || (key === 'p' && ctrlKey)) return () => lit.step('ArrowUp')
    if (key === 'Home' && (ctrlKey || metaKey)) return () => lit.set(0)
    if (key === 'End' && (ctrlKey || metaKey)) return () => lit.set(results.length - 1)
    if (key === 'Delete' && shiftKey && row) return () => row.key && lit.past(() => forget(row, row.key ?? ''))
    if (key !== 'Enter') return
    if (shiftKey && !ctrlKey && !metaKey && !altKey && makes) return () => pick(makes)
    return row && (() => pick(row, event))
  }
  function onKeydown(event: KeyboardEvent) {
    const run = act(event)
    if (!run) return
    event.preventDefault()
    event.stopPropagation()
    run()
  }
</script>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="orden-scrim scrim" transition:fade={{ duration: LAYER.fade }} onclick={dismiss}></div>

  <div
    class="orden-screen palette"
    use:trap
    role="dialog"
    aria-modal="true"
    aria-label="Search notes and commands"
    transition:scale={{ duration: LAYER.rise, start: LAYER.start, easing: cubicOut }}
  >
    <div class="field orden-field">
      {#if viewport.touch}
        <svg class="orden-field-mark mag" viewBox="0 0 13 13" aria-hidden="true"><path d={SEARCH_MARK} /></svg>
      {/if}
      <input
        bind:this={input}
        bind:value={query}
        onkeydown={onKeydown}
        placeholder="Search"
        spellcheck="false"
        autocapitalize="off"
        autocorrect="off"
        role="combobox"
        aria-expanded={results.length > 0}
        aria-controls="orden-palette-list"
        aria-activedescendant={lit.row ? `orden-palette-${lit.at}` : undefined}
        aria-label="Search notes and commands"
      />
      {#if spaced}
        <button
          type="button"
          class="orden-chip scope"
          {@attach shortcuts.tip('Search all spaces or only this one', 'palette.scope')}
          onclick={flipScope}>{onlyHere ? 'Only this space' : 'All spaces'}</button
        >
      {/if}
      {#if viewport.touch}
        <button type="button" class="give" onclick={dismiss}>Cancel</button>
      {/if}
    </div>

    {#if results.length}
      <ul
        bind:this={list}
        use:scrollbar
        use:wholeRows={results}
        id="orden-palette-list"
        role="listbox"
        aria-label="Search notes and commands"
      >
        {#each results as row, index (row.name)}
          {@const where = whereOf(row)}
          {@const from = fromOf(row)}
          {@const drawn = drawnOf(row)}
          {@const setting = row.kind === 'setting' ? row.setting : null}
          {@const quiet = row.kind === 'command' || row.kind === 'make'}
          {@const colour = row.kind === 'host' && row.host.colour}
          {@const tab = row.kind === 'tab' && workspace.shownTabs.find((one) => one.id === row.tab.id)}
          {#if row.head}<li role="none" class="orden-section">{row.head}</li>{/if}
          <li role="none">
            <button
              class="orden-row"
              id="orden-palette-{index}"
              role="option"
              tabindex="-1"
              aria-selected={index === lit.at}
              aria-disabled={dimmed(row) ? 'true' : undefined}
              class:is-lit={index === lit.at}
              class:dim={dimmed(row)}
              style:--depth={row.depth ?? 0}
              onmousemove={() => lit.set(index)}
              onclick={(event) => pick(row, event)}
              use:middleOpens={(event) => opensTab(row) && pick(row, event)}
            >
              {#if row.kind === 'command' && row.command.checked}
                <span class="mark tick">✓</span>
              {:else if row.kind === 'tab'}
                {#if tab}<TabMark {tab} />{:else}<span class="mark"></span>{/if}
              {:else if row.file}
                <FileMark mark={row.file} path={row.path} url={row.url} />
              {:else if setting}
                <svg class="mark drawn" viewBox="0 0 16 16"><path d={setting.icon} /></svg>
              {:else if drawn}
                <svg class="mark drawn" viewBox="0 0 13 13"><path d={drawn} /></svg>
              {:else}
                <span class="mark" class:quiet style:color={colour ? `var(--canvas-${colour})` : undefined}
                  ><Icon
                    icon={null}
                    fallback={row.kind === 'command' ? ChevronRight : row.kind === 'make' ? FilePlus : Server}
                  /></span
                >
              {/if}
              <span class="orden-row-label" dir="auto"
                >{#each pieces(row.label, mode === 'line' ? '' : term) as piece, at (at)}{#if piece.hit}<b
                      >{piece.text}</b
                    >{:else}{piece.text}{/if}{/each}</span
              >
              {#if tab && (isDraft(tab.note) || pageLock.strayed(tab))}<UnsavedDot />{/if}
              {#if where}<span class="where">{where}</span>{/if}
              {#if from}<span class="where from"
                  ><span><SpaceMark id={from.id} name={from.name} /></span>{from.name}</span
                >{/if}
              {#if setting && setting.switched() !== null}
                <span class="flip" aria-hidden="true"
                  ><span class="orden-switch" class:on={setting.switched()}></span></span
                >
              {:else if setting?.value()}
                <span class="value">{setting.value()}</span>
              {:else if row.hint && !viewport.touch}
                <Caps shown={row.hint} />
              {/if}
            </button>
          </li>
        {/each}
      </ul>
    {:else if mode === 'headings' && !headings.length}
      <p class="nothing">No headings in this note</p>
    {:else if term}
      <div class="nothing found">
        <Mascot mood="shrug" size={28} />
        <p>Nothing found</p>
      </div>
    {/if}
  </div>
{/if}

<style>
  .scrim {
    --scrim-z: var(--z-screen);
  }
  .palette {
    --screen-width: var(--screen-list);
    z-index: var(--z-screen);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .field {
    flex: none;
    min-height: 0;
    padding: 0;
    border: none;
    border-bottom: 1px solid var(--line);
    border-radius: 0;
    background: none;
    transition: border-color var(--dur-fast) var(--ease-out);
  }
  .field input {
    padding: var(--space-4);
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-base);
  }
  .give {
    flex: none;
    min-height: var(--touch-row);
    padding: 0 var(--touch-pad);
    border: none;
    background: none;
    color: var(--accent);
    font-family: var(--font-ui);
    font-size: var(--touch-text);
  }
  input::placeholder {
    color: var(--muted);
  }
  ul {
    box-sizing: border-box;
    min-height: 0;
    list-style: none;
    margin: 0;
    padding: var(--space-1);
    overflow-y: auto;
  }
  button.dim {
    opacity: 0.45;
  }
  .mark {
    display: grid;
    place-items: center;
    width: var(--icon-md);
    height: var(--icon-md);
    flex: none;
    stroke: currentColor;
    stroke-width: 1.6;
    fill: none;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .quiet {
    opacity: 0.8;
  }
  svg.drawn {
    stroke-width: 1.2;
    opacity: 0.8;
  }
  .tick {
    min-width: 1em;
    color: var(--accent);
    stroke: none;
  }
  .orden-row-label {
    padding-inline-start: calc(var(--depth) * var(--space-3));
  }
  [role='option'] .orden-row-label:dir(rtl) {
    padding-inline: 0 calc(var(--depth) * var(--space-3));
  }
  .orden-row-label b {
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  .where,
  .value {
    min-width: 0;
    flex: 0 1 auto;
    overflow: hidden;
    color: var(--muted);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .value {
    margin-inline-start: auto;
  }
  .scope {
    margin-inline-end: var(--space-3);
  }
  .from {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .flip {
    display: flex;
    flex: none;
    margin-inline-start: auto;
    scale: 0.8;
  }
  .nothing {
    margin: 0;
    padding: var(--space-4);
    color: var(--muted);
    font-size: var(--text-row);
  }
  .found {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
  }
  .found p {
    margin: 0;
  }
  :global([data-touch]) .palette {
    top: 0;
    left: 0;
    translate: none;
    width: 100%;
    max-height: calc(100dvh - var(--keyboard));
    border-radius: 0 0 var(--radius-lg) var(--radius-lg);
    padding-top: var(--inset-top);
  }
  :global([data-touch]) .palette .field {
    border-color: var(--line);
    box-shadow: none;
  }
  .mag {
    flex: none;
    margin-inline-start: var(--touch-pad);
    stroke: currentColor;
  }
  :global([data-touch]) .field input {
    min-height: var(--touch-row);
    padding: 0 var(--touch-pad);
    font-size: var(--touch-text);
  }
  :global([data-touch]) ul {
    max-height: 60dvh;
    padding-bottom: var(--touch-bottom);
  }
</style>
