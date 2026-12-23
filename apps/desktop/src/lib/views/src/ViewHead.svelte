<script lang="ts">
  import type { Snippet } from 'svelte'
  import { ORDER_MARK, segmented } from '../../ui-kit/src/api'
  import ArrangeBuilder from './ArrangeBuilder.svelte'
  import AutomationsBuilder from './AutomationsBuilder.svelte'
  import ButtonBuilder from './ButtonBuilder.svelte'
  import ColourBuilder from './ColourBuilder.svelte'
  import { renameView, setBaseOrden, setViewOrden } from './edit'
  import FilterBuilder from './FilterBuilder.svelte'
  import type { Kit } from './kit'
  import { layoutsFor, pickLayout } from './layout'
  import type { Builder, Panel } from './live.svelte'
  import { ADD_MARK, FILTER_MARK, GROUP_MARK, LAYOUT_MARKS } from './marks'
  import { LOCK_MARK } from '../../sharing/src/api'
  import FormulaBuilder from './FormulaBuilder.svelte'
  import NameBuilder from './NameBuilder.svelte'
  import OptionsBuilder from './OptionsBuilder.svelte'
  import RollupBuilder from './RollupBuilder.svelte'
  import Popover from './Popover.svelte'
  import NameField from './NameField.svelte'
  import ViewSettings from './ViewSettings.svelte'
  import { UNLOCKING, viewMenus, viewTitle } from './view-menus'
  import { layoutName, layoutOf, propertyName } from './words'

  const {
    kit,
    title,
    onadd,
  }: {
    kit: Kit
    title: string
    onadd: () => void
  } = $props()
  const live = $derived(kit.live)
  const view = $derived(live.view)
  const base = $derived(live.base)
  const layout = $derived(layoutOf(view?.type ?? 'table'))
  type Tool = 'filter' | 'sort' | 'group'
  const TOOLS = [
    { id: 'filter', mark: FILTER_MARK, label: 'Filter' },
    { id: 'sort', mark: ORDER_MARK, label: 'Sort' },
    { id: 'group', mark: GROUP_MARK, label: 'Group' },
  ] as const
  const builder = $derived(typeof live.panel === 'object' ? live.panel : null)
  const tabbed = $derived(kit.spec.builtin === undefined)
  const notes = $derived((view?.orden.rows ?? 'notes') === 'notes')
  const BUILDERS: Record<Builder['kind'], string> = {
    colour: 'Colour',
    automations: 'Automations',
    rollup: 'Rollup',
    button: 'Button',
    options: 'Options',
    formula: 'Formula',
    name: 'Rename',
  }
  let renaming = $state.raw<(() => number) | null>(null)
  const menus = $derived(viewMenus(kit, title, (place) => (renaming = place)))
  const shut = () => (live.panel = null)
  const toggle = (which: Panel) => (live.panel = live.panel === which ? null : which)
  const sortWords = $derived((view?.sort ?? []).map((one) => propertyName(one.property, base)).join(', '))
  const active = $derived({
    filter: view?.filters !== undefined,
    sort: (view?.sort.length ?? 0) > 0,
    group: view?.groupBy !== undefined,
  })
</script>

{#snippet layer(start: boolean)}
  <Popover {start} open={builder !== null} label={builder ? BUILDERS[builder.kind] : ''} onclose={shut}>
    {#each builder ? [builder] : [] as one (one)}
      {#if one.kind === 'colour'}
        <ColourBuilder {kit} />
      {:else if one.kind === 'automations'}
        <AutomationsBuilder {kit} />
      {:else if one.kind === 'rollup'}
        <RollupBuilder {kit} column={one.column} />
      {:else if one.kind === 'button'}
        <ButtonBuilder {kit} column={one.column} />
      {:else if one.kind === 'options'}
        <OptionsBuilder {kit} column={one.column} />
      {:else if one.kind === 'formula'}
        <FormulaBuilder {kit} column={one.column} />
      {:else if one.kind === 'name'}
        <NameBuilder {kit} column={one.column} />
      {/if}
    {/each}
  </Popover>
{/snippet}
{#snippet nameField(value: string)}
  <NameField
    label="Rename"
    {value}
    width={tabbed ? '12rem' : '30%'}
    ondone={(words: string | null) => {
      const at = renaming?.() ?? -1
      renaming = null
      if (words !== null) void kit.changed((b, here) => renameView(b, here, words), { at })
    }}
  />
{/snippet}
{#snippet lock()}
  {#if live.locked}
    {#key live.refused}
      <button
        type="button"
        class="orden-glyph lock"
        class:shake={live.refused > 0}
        disabled={!kit.writable}
        title="Unlock view"
        aria-label="Unlock view"
        onclick={() =>
          void kit.changed(
            (b, at) => setBaseOrden(setViewOrden(b, at, { locked: undefined }), { locked: undefined }),
            UNLOCKING,
          )}
      >
        <svg viewBox="0 0 24 24" class="lock">
          {#each LOCK_MARK as [tag, attrs], index (index)}<svelte:element this={tag} {...attrs} />{/each}
        </svg>
      </button>
    {/key}
  {/if}
{/snippet}
{#snippet searchField()}
  {#if !kit.compact}
    <label class="orden-field search">
      <svg class="orden-field-mark" viewBox="0 0 13 13" aria-hidden="true"
        ><path d="M5.5 1.5a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM8.6 8.6l3 3" /></svg
      >
      <input
        type="search"
        value={live.typed}
        aria-label="Search"
        placeholder="Search"
        oninput={(event) => live.search(event.currentTarget.value)}
        onkeydown={(event) => {
          if (event.key === 'Escape' && live.typed) {
            event.preventDefault()
            event.stopPropagation()
            live.search('')
          }
        }}
      />
    </label>
  {/if}
{/snippet}
{#snippet arranger(tool: Tool)}
  {#if tool === 'filter'}
    <FilterBuilder {kit} />
  {:else}
    <ArrangeBuilder {kit} part={tool} />
  {/if}
{/snippet}
{#snippet opener(which: Panel & string, label: string, mark: Snippet, inside: Snippet, set = false)}
  <div class="tool">
    <button
      type="button"
      class="orden-glyph"
      class:set
      class:open={live.panel === which}
      data-opens-popover
      title={label}
      aria-label={label}
      aria-expanded={live.panel === which}
      onclick={() => toggle(which)}
    >
      {@render mark()}
    </button>
    <Popover open={live.panel === which} {label} onclose={shut}>
      {@render inside()}
    </Popover>
  </div>
{/snippet}
{#snippet tools(which: readonly Tool[])}
  {#each TOOLS.filter((one) => which.includes(one.id)) as tool (tool.id)}
    {#snippet mark()}<svg viewBox="0 0 13 13"><path d={tool.mark} /></svg>{/snippet}
    {#snippet inside()}{@render arranger(tool.id)}{/snippet}
    {@render opener(tool.id, tool.label, mark, inside, active[tool.id])}
  {/each}
{/snippet}
{#snippet dots()}
  <svg viewBox="0 0 13 13" aria-hidden="true" class="dots"
    ><circle cx="3" cy="6.5" r="0.9" /><circle cx="6.5" cy="6.5" r="0.9" /><circle cx="10" cy="6.5" r="0.9" /></svg
  >
{/snippet}
{#snippet settings()}
  <ViewSettings
    {kit}
    more={(event?: MouseEvent) =>
      menus.more(event).map((row) => (row ? { ...row, run: () => (shut(), row.run()) } : row))}
  />
{/snippet}
{#snippet plusButton()}
  {#if kit.adds}
    <button
      type="button"
      class="orden-glyph"
      title="New note"
      aria-label={notes ? 'New note' : 'Add task'}
      onclick={onadd}
      oncontextmenu={menus.newNote}
    >
      <svg viewBox="0 0 13 13"><path d={ADD_MARK} /></svg>
    </button>
  {/if}
{/snippet}

{#snippet chip(which: 'chip-filter' | 'chip-sort', label: string, tool: Tool)}
  <div class="tool">
    <button
      type="button"
      class="orden-chip is-on"
      data-opens-popover
      disabled={!kit.writable}
      aria-expanded={live.panel === which}
      onclick={() => toggle(which)}>{label}</button
    >
    <Popover start open={live.panel === which} {label} onclose={shut}>
      {@render arranger(tool)}
    </Popover>
  </div>
{/snippet}

{#if tabbed}
  <div class="head tabbed" class:compact={kit.compact}>
    {#if kit.file !== null && !kit.compact}
      <h1 class="title">{title}</h1>
    {/if}
    <div class="bar">
      <div class="tabs" role="tablist" aria-label="Views">
        {#each base?.views ?? [] as one, at (at)}
          {#if renaming?.() === at}
            {@render nameField(one.name)}
          {:else}
            <button
              type="button"
              role="tab"
              class="tab"
              class:on={at === live.at}
              aria-selected={at === live.at}
              onclick={() => {
                shut()
                live.at = at
              }}
              ondblclick={() => {
                if (kit.writable) renaming = live.followed(at)
              }}
              oncontextmenu={(event) => menus.tab(event, at)}
            >
              <svg viewBox="0 0 13 13" aria-hidden="true"><path d={LAYOUT_MARKS[layoutOf(one.type)]} /></svg>
              <span class="words">{one.name || title}</span>
            </button>
          {/if}
        {/each}
        {#if kit.writable}
          <button type="button" class="orden-glyph" title="New view" aria-label="New view" onclick={menus.newView}>
            <svg viewBox="0 0 13 13" aria-hidden="true"><path d={ADD_MARK} /></svg>
          </button>
        {/if}
      </div>
      {@render lock()}
      <span class="spring"></span>
      {#if kit.writable}{@render tools(['filter', 'sort'])}{/if}
      {@render searchField()}
      {#if kit.writable}{@render opener('settings', 'Settings', dots, settings)}{/if}
      <div class="tool">{@render layer(false)}</div>
      {#if !kit.compact || notes}{@render plusButton()}{/if}
    </div>
    {#if active.filter || active.sort}
      <div class="chips">
        {#if active.sort}{@render chip('chip-sort', sortWords, 'sort')}{/if}
        {#if active.filter}{@render chip('chip-filter', 'Filter', 'filter')}{/if}
      </div>
    {/if}
  </div>
{:else}
  <div class="head" class:compact={kit.compact}>
    {#if renaming?.() === live.at}
      {@render nameField(view?.name ?? '')}
    {:else}
      <div class="tool named">
        <button type="button" class="name" onclick={menus.name} oncontextmenu={menus.name}>
          <span class="words">{viewTitle(kit, title)}</span>
          <svg viewBox="0 0 13 13" aria-hidden="true"><path d="M3.8 5.2l2.7 2.7 2.7-2.7" /></svg>
        </button>
        {@render layer(true)}
      </div>
    {/if}

    {@render lock()}

    {#if kit.writable}
      <div class="orden-segmented layouts" role="tablist" aria-label="Layout" use:segmented>
        {#each layoutsFor(kit) as one (one)}
          <button
            type="button"
            role="tab"
            class:on={layout === one}
            aria-selected={layout === one}
            title={layoutName(one)}
            aria-label={layoutName(one)}
            onclick={() => pickLayout(kit, one)}
          >
            <svg viewBox="0 0 13 13"><path d={LAYOUT_MARKS[one]} /></svg>
          </button>
        {/each}
      </div>
    {/if}

    <span class="spring"></span>

    {#if kit.writable}{@render tools(['filter', 'sort', 'group'])}{/if}

    {@render searchField()}

    {@render plusButton()}
  </div>
{/if}

<style>
  .head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--header-height);
    padding: var(--space-2) var(--space-3);
    border-bottom: 1px solid var(--line);
    font-family: var(--font-ui);
  }
  .head.compact {
    min-height: 0;
    padding: var(--space-1) var(--space-2);
    border-bottom: none;
  }
  .name {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    max-width: 30%;
    padding: 0 var(--space-2);
    height: var(--row-height);
    border: none;
    border-radius: var(--radius-row);
    background: none;
    color: var(--text-strong);
    font: inherit;
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
    cursor: default;
    transition: background var(--dur-fast) var(--ease-out);
  }
  .compact .name {
    font-size: var(--text-row);
  }
  @media (hover: hover) {
    .name:hover {
      background: var(--surface-hover);
    }
  }
  .words {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .head svg {
    flex: none;
    width: var(--icon-md);
    height: var(--icon-md);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.3;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .named {
    min-width: 0;
    max-width: 30%;
  }
  .named .name {
    max-width: 100%;
  }
  .lock {
    color: var(--muted-strong);
  }
  .head.tabbed {
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-1);
    padding-bottom: 0;
  }
  .head.tabbed.compact {
    padding-bottom: var(--space-1);
  }
  .title {
    margin: var(--space-2) var(--space-2) var(--space-1);
    color: var(--text-strong);
    font-size: var(--text-title, 1.6rem);
    font-weight: var(--weight-strong);
    line-height: 1.2;
    overflow-wrap: anywhere;
  }
  .bar {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
  }
  .tabs {
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .tabs::-webkit-scrollbar {
    display: none;
  }
  .tab {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
    max-width: 14rem;
    height: var(--row-height);
    padding: 0 var(--space-2);
    border: none;
    border-radius: var(--radius-row) var(--radius-row) 0 0;
    background: none;
    box-shadow: inset 0 -2px 0 transparent;
    color: var(--muted-strong);
    font: inherit;
    font-size: var(--text-sm);
    cursor: default;
    transition:
      color var(--dur-fast) var(--ease-out),
      background var(--dur-fast) var(--ease-out);
  }
  .tab.on {
    box-shadow: inset 0 -2px 0 var(--text-strong);
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  @media (hover: hover) {
    .tab:hover {
      background: var(--surface-hover);
    }
  }
  .head svg.lock {
    stroke-width: 2;
  }
  .head svg.dots {
    fill: currentColor;
    stroke: none;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    padding: var(--space-1) 0 var(--space-2);
  }
  .chips .orden-chip {
    max-width: 20rem;
  }
  .lock.shake {
    animation: shake var(--dur-base) var(--ease-out);
    color: var(--accent);
  }
  @keyframes shake {
    20%,
    60% {
      translate: -2px 0;
    }
    40%,
    80% {
      translate: 2px 0;
    }
  }
  .layouts button {
    display: grid;
    place-items: center;
    padding: 0 var(--space-2);
  }
  .spring {
    flex: 1;
  }
  .tool {
    position: relative;
  }
  .orden-glyph.set {
    color: var(--accent);
  }
  .orden-glyph.open {
    background: var(--surface-press);
  }
  .search {
    width: 168px;
    min-height: var(--row-height-sm);
  }
  :global([data-touch]) .search {
    display: none;
  }
  :global([data-touch]) .head {
    flex-wrap: wrap;
    row-gap: var(--space-1);
  }
  :global([data-touch]) .head.tabbed {
    flex-wrap: nowrap;
  }
  :global([data-touch]) .name {
    max-width: none;
    flex: 1;
  }
  :global([data-touch]) .spring {
    display: none;
  }
  :global([data-touch]) .layouts {
    order: 1;
    flex-basis: 100%;
  }
</style>
