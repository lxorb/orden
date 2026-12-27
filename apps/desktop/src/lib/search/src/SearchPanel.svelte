<script module lang="ts">
  const bases = onceLoaded(() => import('@orden/bases'))
</script>

<script lang="ts">
  import { onceLoaded, untilLoaded, pressLoaded } from '@orden/contracts'
  import type { Entry } from '@orden/contracts'
  import { untrack } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { shownName, relativeTo, dur, fly } from '../../platform/src/api'
  import { Mascot } from '../../mascot/src/api'
  import { Lit } from '../../ui-controls/src/api'
  import { ARCHIVE_MARK, roving, SEARCH_MARK, viewport } from '../../ui-kit/src/api'
  import { hitKey, search } from './panel.svelte'
  import { OPERATORS, toldOf } from '@orden/scan/search/query'
  import { searchWarmth, type Warming } from './api'
  import { chosen, completing, naming, nearest, offered } from '@orden/scan/search/suggest'
  import { type Hit, lineNow } from '@orden/scan/search/match'
  import { pieces, taskOf, taskWordsOf } from '@orden/scan/search/task'
  import { Suggest } from '../../matching/src/api'
  import { nodesIn, tagTree } from './tag-tree'
  import TagTree from './TagTree.svelte'
  import { isScratchpad, pad } from '../../scratchpad/src/api'
  import { workspace, howFor, middleOpens, tabAsk } from '../../workspace/src/api'

  const { ongoto }: { ongoto?: ((line: number) => void) | undefined } = $props()
  const STAR = 'M6.5 1.6l1.55 3.14 3.47.5-2.51 2.45.59 3.45L6.5 9.5 3.4 11.14l.59-3.45L1.48 5.24l3.47-.5z'
  const SWAP = 'M1.8 4h7.4M7.4 2.2 9.2 4 7.4 5.8M11.2 9H3.8M5.6 7.2 3.8 9l1.8 1.8'
  const TICK = 'M2.6 6.6 5 9l5.4-5.4'
  let warm = $state<Warming>()
  void untilLoaded(searchWarmth).then((one) => (warm = one))
  let field = $state<HTMLInputElement>()
  let replacing = $state<HTMLInputElement>()
  $effect(() => {
    if (!field) return
    const end = field.value.length
    field.setSelectionRange(end, end)
    caret = end
  })
  let panel = $state<HTMLElement>()
  const here = () => panel?.contains(document.activeElement)
  $effect(() => {
    if (search.replacing && here()) replacing?.focus()
  })
  $effect.pre(() => {
    if (search.replacing) return () => here() && field?.focus()
  })
  let focused = $state(false)
  let shut = $state(false)
  let caret = $state(0)
  const foldersIn = (entry: Entry): string[] =>
    entry.children.flatMap((one) => (one.is_dir ? [one.path, ...foldersIn(one)] : []))
  const folders = $derived.by(() => {
    const { activeSpace, tree } = workspace
    if (!activeSpace || !tree) return []
    return foldersIn(tree)
      .map((path) => `${relativeTo(activeSpace.root, path)}/`)
      .sort()
  })
  const names = $derived.by(() => {
    const notes = workspace.notes.filter((note) => search.archived || !workspace.archive.has(note.path))
    return [...new Set(notes.map((note) => shownName(note.name)))].sort()
  })
  const tags = $derived(tagTree(workspace.tags))
  const tagPaths = $derived(nodesIn(tags).map((node) => node.path))
  const asking = $derived(focused && !shut ? (completing(search.text, caret) ?? naming(search.text, caret)) : null)
  const suggestions = $derived.by(() => {
    if (!asking) return []
    if (asking.field === 'name') return offered(asking.typed, OPERATORS)
    if (asking.field === 'tag') return nearest(asking.typed, tagPaths)
    return offered(asking.typed, asking.field === 'path' ? folders : names)
  })
  $effect(() => {
    const root = workspace.activeSpace?.root ?? null
    untrack(() => search.forSpace(root))
  })
  const lit = new Lit(
    () => suggestions,
    (one) => one,
  )
  const listing = $derived(suggestions.length > 0)
  $effect(() => {
    const first = listing && asking?.field !== 'name' ? 0 : -1
    untrack(() => lit.set(first))
  })
  const searchMark = $derived(search.asks ? workspace.bookmarks.forSearch(search.text) : null)
  const unfinished = $derived(toldOf(search.ended, search.hits.length > 0))
  const groups = $derived.by(() => {
    const out: { first: Hit; archived: boolean; hits: Hit[] }[] = []
    for (const hit of search.hits) {
      const last = out.at(-1)
      if (last?.first.path === hit.path) last.hits.push(hit)
      else out.push({ first: hit, archived: search.archived && workspace.archive.has(hit.path), hits: [hit] })
    }
    return [...out.filter((group) => !group.archived), ...out.filter((group) => group.archived)]
  })
  type InField = Event & { currentTarget: HTMLInputElement }
  const follow = ({ currentTarget }: InField) => {
    caret = currentTarget.selectionStart ?? currentTarget.value.length
  }
  function typing(event: InField) {
    follow(event)
    shut = false
    search.ask(event.currentTarget.value)
  }
  function take(value: string) {
    if (!asking) return
    const next = chosen(search.text, asking, value)
    search.ask(next.text)
    caret = next.caret
    queueMicrotask(() => {
      field?.focus()
      field?.setSelectionRange(next.caret, next.caret)
    })
  }
  function actOf(key: string): (() => void) | undefined {
    if (listing && (key === 'ArrowDown' || key === 'ArrowUp')) return () => lit.step(key)
    if (key === 'Enter' || key === 'Tab') {
      const { row } = lit
      return row === undefined ? undefined : () => take(row)
    }
    if (key !== 'Escape') return
    if (listing) return () => (shut = true)
    if (search.replacing) return () => search.closeReplace()
    if (search.text) return () => search.ask('')
    return () => workspace.showPanel('tree')
  }
  function onKeydown(event: KeyboardEvent) {
    const act = actOf(event.key)
    if (!act) return
    event.preventDefault()
    act()
  }
  async function ticked(event: Event, hit: Hit) {
    event.preventDefault()
    event.stopPropagation()
    const words = taskWordsOf(hit)
    const hash = words === null ? undefined : (await pressLoaded(bases)).taskHash(words)
    if (await workspace.toggleTaskAt(hit.path, hit.line, hash)) search.ask(search.text)
  }
  async function openHit(hit: Hit, press: MouseEvent) {
    const ask = tabAsk(press)
    const how = howFor(ask, viewport.touch ? { preview: true } : {})
    if (hit.page !== undefined) return workspace.openPdf(hit.path, hit.page, how)
    if (hit.tab !== undefined) {
      workspace.activate(hit.tab)
      return ongoto?.(hit.line)
    }
    if (isScratchpad(hit.path)) return (await pad()).show(hit.line)
    await workspace.open(hit.path, how)
    const note = workspace.documentAt(hit.path)
    if (note && ask !== 'behind') workspace.goto = { path: hit.path, line: lineNow(hit, note.text) }
  }
</script>

<div bind:this={panel} class="find" data-search={warm?.said}>
  <div class="row">
    <div class="box">
      <svg class="orden-field-mark mag" viewBox="0 0 13 13"><path d={SEARCH_MARK} /></svg>

      <!-- svelte-ignore a11y_autofocus -->
      <input
        bind:this={field}
        class="orden-field query"
        class:wide={search.asks}
        value={search.text}
        oninput={typing}
        onkeyup={follow}
        onclick={follow}
        onfocus={() => (focused = true)}
        onblur={() => (focused = false)}
        onkeydown={onKeydown}
        placeholder={focused && !search.text ? 'path: tag: file: -word "…" /re/' : 'Search this space'}
        spellcheck="false"
        autocapitalize="off"
        autocorrect="off"
        role="combobox"
        aria-label="Search this space"
        aria-expanded={listing}
        aria-controls="orden-search-values"
        aria-activedescendant={lit.at < 0 ? undefined : `orden-search-values-${lit.at}`}
        autofocus
      />

      <span class="ends">
        {#if search.asks && search.hits.length}
          <span class="found" transition:fly={{ x: 6, duration: dur(130), easing: cubicOut }}>
            {search.hits.length}
          </span>
        {/if}

        {#if searchMark}
          {@const kept = workspace.bookmarks.has(searchMark)}
          {@const label = kept ? 'Remove from Essentials' : 'Add to Essentials'}
          <button
            class="star"
            class:on={kept}
            title={label}
            aria-label={label}
            aria-pressed={kept}
            onclick={() => workspace.bookmarks.toggle(searchMark)}
            transition:fly={{ x: 6, duration: dur(130), easing: cubicOut }}
          >
            <svg viewBox="0 0 13 13"><path d={STAR} /></svg>
          </button>
        {/if}
      </span>
      {#if listing}
        <Suggest
          id="orden-search-values"
          label="Values"
          values={suggestions}
          typed={asking?.typed ?? ''}
          active={lit.at}
          onchoose={take}
        />
      {/if}
    </div>

    {#snippet swap(label: string, on: boolean, d: string, press: () => void)}
      <button class="swap" class:active={on} title={label} aria-label={label} aria-pressed={on} onclick={press}>
        <svg viewBox="0 0 13 13"><path {d} /></svg>
      </button>
    {/snippet}
    {#if search.writable}
      {@render swap('Replace', search.replacing, SWAP, () => search.toggleReplace())}
    {/if}
    {#if workspace.archive.any || search.archived}
      {@render swap('Archived', search.archived, ARCHIVE_MARK, () => search.showArchived(!search.archived))}
    {/if}
  </div>

  {#if search.replacing}
    <div class="row" transition:fly={{ y: -6, duration: dur(130), easing: cubicOut }}>
      <input
        bind:this={replacing}
        class="orden-field query"
        value={search.replacement}
        oninput={(event) => (search.replacement = event.currentTarget.value)}
        onkeydown={(event) => {
          if (event.key === 'Escape') search.closeReplace()
          if (event.key === 'Enter') void search.replace()
        }}
        placeholder="Replace with"
        aria-label="Replace with"
        spellcheck="false"
        autocapitalize="off"
        autocorrect="off"
      />

      <button class="apply" disabled={!search.chosen.length} onclick={() => void search.replace()}>
        Replace<span class="count">{search.chosen.length}</span>
      </button>
    </div>
  {/if}
</div>

{#if search.asks && !search.running && (unfinished !== null || !groups.length)}
  <div class="none">
    {#if !groups.length}<Mascot mood="shrug" size={32} />{/if}
    <p class="empty-text">{unfinished ?? 'Nothing found'}</p>
  </div>
{/if}
{#if groups.length}
  <ul
    class="orden-plain-list"
    use:roving={{
      rows: '.hit',
      open: (row) => row.click(),
      peek: (row) => {
        row.click()
        row.focus()
      },
    }}
  >
    {#each groups as group, index (`${group.first.path}:${index}`)}
      <li class="group">
        <div class="orden-section note orden-one-line">
          {#if group.first.score !== undefined}<span class="guess" title="Close match">~</span
            >{/if}{#if group.archived}<svg class="archived" viewBox="0 0 13 13" aria-label="Archived"
              ><path d={ARCHIVE_MARK} /></svg
            >{/if}{shownName(group.first.name)}
        </div>

        {#each group.hits as hit (hitKey(hit))}
          {@const task = hit.tab === undefined ? taskOf(hit) : null}
          {@const { text, ranges } = task ?? hit}
          {@const show = (event: MouseEvent) => void openHit(hit, event)}
          <div class="line">
            {#if search.replacing && hit.tab === undefined && !hit.bare}
              <button
                class="tick"
                class:on={search.keeps(hit)}
                role="checkbox"
                aria-checked={search.keeps(hit)}
                aria-label={hit.text}
                onclick={() => search.toggle(hit)}
              >
                <svg viewBox="0 0 13 13"><path d={TICK} /></svg>
              </button>
            {/if}

            {#if task}
              <input
                type="checkbox"
                class="orden-checkbox"
                checked={task.done}
                aria-label={task.text}
                onclick={(event) => void ticked(event, hit)}
              />
            {/if}
            <button class="orden-row is-short hit" onclick={show} use:middleOpens={show}>
              {#each pieces(text, ranges) as piece, at (at)}
                {#if piece.mark}<mark>{piece.text}</mark>{:else}{piece.text}{/if}
              {/each}

              {#if hit.page !== undefined}
                <span class="orden-row-meta">Page {hit.page}</span>
              {/if}
            </button>
          </div>
        {/each}
      </li>
    {/each}
  </ul>
{:else if !search.text.trim() && tags.length}
  <TagTree nodes={tags} />
{/if}

<style>
  .find {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin-bottom: var(--space-2);
  }
  .row {
    display: flex;
    align-items: stretch;
    gap: var(--space-1);
  }
  .box {
    position: relative;
    flex: 1;
    min-width: 0;
  }
  .query {
    padding-inline-start: calc(var(--row-pad) + var(--icon-md) + var(--row-gap));
    transition: padding-inline-end var(--dur-fast) var(--ease-out);
  }
  .query.wide {
    padding-inline-end: 56px;
  }
  .mag {
    position: absolute;
    inset-inline-start: var(--row-pad);
    top: 50%;
    transform: translateY(-50%);
    pointer-events: none;
  }
  .ends {
    position: absolute;
    inset-block: 0;
    inset-inline-end: 5px;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    pointer-events: none;
  }
  .found {
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
  }
  .star,
  .swap,
  .tick {
    flex: none;
    display: grid;
    place-items: center;
    padding: 0;
    border: 1px solid transparent;
    border-radius: var(--radius-row);
    background: none;
    color: var(--muted);
    cursor: default;
    transition:
      background var(--dur-fast) var(--ease-out),
      border-color var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out),
      transform var(--dur-fast) var(--ease-spring);
  }
  .star:hover,
  .swap:hover {
    background: var(--surface-hover);
    color: var(--text);
  }
  .star:focus-visible,
  .swap:focus-visible {
    outline-offset: -1px;
  }
  .star {
    pointer-events: auto;
    width: calc(var(--row-height) - 6px);
    height: calc(var(--row-height) - 6px);
    border: none;
  }
  .star:active {
    transform: scale(0.88);
  }
  .star.on {
    color: var(--accent);
  }
  .star.on svg {
    fill: currentColor;
  }
  .swap {
    width: var(--row-height);
  }
  .swap:active {
    background: var(--surface-press);
  }
  .swap.active {
    border-color: var(--accent-line);
    background: var(--accent-soft);
    color: var(--accent);
  }
  .apply {
    flex: none;
    display: flex;
    align-items: baseline;
    gap: 5px;
    min-height: var(--row-height);
    padding: 0 10px;
    border: 1px solid transparent;
    border-radius: var(--radius-row);
    background: var(--accent);
    color: var(--accent-ink);
    font-family: var(--font-ui);
    font-size: var(--text-row);
    cursor: default;
    transition:
      background var(--dur-fast) var(--ease-out),
      opacity var(--dur-fast) var(--ease-out);
  }
  .apply:hover:not(:disabled) {
    background: var(--accent-hover);
  }
  .apply:active:not(:disabled) {
    background: var(--accent-press);
  }
  .apply .count {
    color: inherit;
    opacity: 0.75;
  }
  .apply:focus-visible,
  .tick:focus-visible {
    outline-offset: 1px;
  }
  .group + .group {
    margin-top: var(--space-2);
  }
  .note {
    display: block;
    color: var(--accent);
  }
  .guess {
    margin-inline-end: 3px;
    color: var(--muted);
  }
  .tick svg,
  svg.archived {
    width: var(--icon-sm);
    height: var(--icon-sm);
  }
  svg.archived {
    margin-inline-end: var(--space-1);
    vertical-align: -2px;
  }
  .line {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .line > .orden-checkbox {
    flex: none;
    margin-block: 0;
    margin-inline: var(--row-pad) 0;
  }
  .hit {
    flex: 1;
    min-width: 0;
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    line-height: var(--row-height-sm);
  }
  mark {
    border-radius: 3px;
    background: var(--accent-soft);
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  .tick {
    width: var(--icon-md);
    height: var(--icon-md);
    margin-inline-start: var(--space-1);
    border-color: var(--line-strong);
    border-radius: 4px;
    color: transparent;
  }
  .tick:hover {
    border-color: var(--accent-line);
  }
  .tick:active {
    transform: scale(0.86);
  }
  .tick.on {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--accent-ink);
  }
  .none {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-5);
  }
  .empty-text {
    margin: 0 var(--row-pad);
    font-size: var(--text-row);
    color: var(--muted);
  }
  svg {
    width: var(--icon-md);
    height: var(--icon-md);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.35;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  :global([data-touch]) .query.wide {
    padding-inline-end: calc(var(--touch-target) + 2.5rem);
  }
  :global([data-touch]) .find {
    padding-inline: var(--space-2);
  }
  :global([data-touch]) .ends {
    inset-inline-end: 0;
  }
  :global([data-touch]) .star {
    width: var(--touch-target);
    height: var(--touch-target);
  }
  :global([data-touch]) .swap,
  :global([data-touch]) .apply {
    min-height: var(--touch-target);
  }
  :global([data-touch]) .swap {
    width: var(--touch-target);
  }
  :global([data-touch]) .empty-text {
    font-size: var(--touch-text);
  }
</style>
