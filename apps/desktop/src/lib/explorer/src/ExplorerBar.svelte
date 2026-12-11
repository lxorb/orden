<script lang="ts">
  import { dropOver, menu } from '../../ui-kit/src/api'
  import ArrowLeft from 'lucide/dist/esm/icons/arrow-left.mjs'
  import ArrowRight from 'lucide/dist/esm/icons/arrow-right.mjs'
  import ArrowUp from 'lucide/dist/esm/icons/arrow-up.mjs'
  import Eye from 'lucide/dist/esm/icons/eye.mjs'
  import EyeOff from 'lucide/dist/esm/icons/eye-off.mjs'
  import PanelLeft from 'lucide/dist/esm/icons/panel-left.mjs'
  import PanelRight from 'lucide/dist/esm/icons/panel-right.mjs'
  import Search from 'lucide/dist/esm/icons/search.mjs'
  import List from 'lucide/dist/esm/icons/list.mjs'
  import LayoutGrid from 'lucide/dist/esm/icons/layout-grid.mjs'
  import Columns from 'lucide/dist/esm/icons/columns-3.mjs'
  import ArrowUpDown from 'lucide/dist/esm/icons/arrow-up-down.mjs'
  import type { IconNode } from 'lucide'
  import { tick } from 'svelte'
  import { shortcuts } from '../../shortcuts/src/api'
  import { explorerOn } from '../../gates/src/api'
  import { TurnButton } from '../../ui-controls/src/api'
  import { crumbsOf, typedFolder } from './crumbs'
  import { dropInto, over } from './drag'
  import { sortMenu } from './menu'
  import { turnLabel, turnTab } from './turn'
  import { places } from './places.svelte'
  import { explorerPrefs } from './prefs.svelte'
  import type { ExplorerView } from './view.svelte'

  /* eslint-disable prefer-const -- `typing` is bound, so the three are one `let` */
  let {
    view,
    typing = $bindable(false),
    filtering = $bindable(false),
    onleave,
  }: {
    view: ExplorerView
    typing?: boolean
    filtering?: boolean
    onleave: () => void
  } = $props()
  /* eslint-enable prefer-const */
  const crumbs = $derived(view.folder ? crumbsOf(view.folder) : [])
  let field = $state<HTMLInputElement>()
  let typed = $state('')
  $effect(() => {
    if (!typing) return
    typed = view.folder ?? ''
    void tick().then(() => {
      field?.focus()
      field?.select()
    })
  })
  async function go() {
    const home = places.list.find((one) => one.kind === 'home')?.path ?? null
    const folder = typedFolder(typed, view.folder ?? '', home)
    typing = false
    onleave()
    if (folder) await view.go(folder)
  }
  let filterField = $state<HTMLInputElement>()
  $effect(() => {
    if (filtering) void tick().then(() => filterField?.focus())
  })
  function filterKey(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault()
      view.searchBelow(view.filter)
      onleave()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      view.filter = ''
      view.endSearch()
      filtering = false
      onleave()
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      onleave()
    }
  }
  function onkey(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault()
      void go()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      typing = false
      onleave()
    }
  }
</script>

{#snippet glyph(mark: IconNode)}
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {#each mark as [tag, attrs], index (index)}
      <svelte:element this={tag} {...attrs} />
    {/each}
  </svg>
{/snippet}

<div class="bar">
  <button
    class="orden-glyph"
    {@attach shortcuts.tip('Back', 'app.back')}
    aria-label="Back"
    disabled={!view.canGoBack}
    onclick={() => view.back()}>{@render glyph(ArrowLeft)}</button
  >
  <button
    class="orden-glyph"
    {@attach shortcuts.tip('Forward', 'app.forward')}
    aria-label="Forward"
    disabled={!view.canGoForward}
    onclick={() => view.forward()}>{@render glyph(ArrowRight)}</button
  >
  <button
    class="orden-glyph"
    {@attach shortcuts.tip('Folder above', 'explorer.parent')}
    aria-label="Folder above"
    disabled={!view.canGoUp}
    onclick={() => view.up()}>{@render glyph(ArrowUp)}</button
  >

  {#if typing}
    <input
      bind:this={field}
      bind:value={typed}
      class="orden-field path"
      aria-label="Path"
      spellcheck="false"
      autocomplete="off"
      onkeydown={onkey}
      onblur={() => (typing = false)}
    />
  {:else}
    <nav class="crumbs" aria-label="Path">
      {#each crumbs as crumb, index (crumb.path)}
        {#if index > 0}<span class="step" aria-hidden="true">›</span>{/if}
        <button
          class="crumb"
          class:is-here={index === crumbs.length - 1}
          use:dropOver={(event) => over(event, view, crumb.path)}
          ondrop={(event) => dropInto(view, event, crumb.path)}
          aria-current={index === crumbs.length - 1 ? 'location' : undefined}
          onclick={() => view.go(crumb.path)}>{crumb.name}</button
        >
      {/each}
      <button
        class="past"
        tabindex="-1"
        {@attach shortcuts.tip('Type a location', 'explorer.location')}
        aria-label="Type a location"
        onclick={() => (typing = true)}
      ></button>
    </nav>
  {/if}

  {#if filtering || view.filter || view.search}
    <input
      bind:this={filterField}
      bind:value={view.filter}
      class="orden-field filter"
      aria-label="Filter"
      placeholder="Filter"
      spellcheck="false"
      autocomplete="off"
      onkeydown={filterKey}
    />
  {/if}
  <button
    class="orden-glyph"
    class:is-on={filtering || !!view.filter || !!view.search}
    {@attach shortcuts.tip('Filter', 'explorer.filter')}
    aria-label="Filter"
    onclick={() => (filtering = !filtering)}>{@render glyph(Search)}</button
  >
  <button
    class="orden-glyph sort"
    title="Sort"
    aria-label="Sort"
    aria-haspopup="menu"
    onclick={(event) => menu.show(event, sortMenu(view))}>{@render glyph(ArrowUpDown)}</button
  >
  <button
    class="orden-glyph"
    class:is-on={explorerPrefs.view === 'list'}
    {@attach shortcuts.tip('List', 'explorer.list')}
    aria-label="List"
    aria-pressed={explorerPrefs.view === 'list'}
    onclick={() => explorerPrefs.show('list')}>{@render glyph(List)}</button
  >
  <button
    class="orden-glyph"
    class:is-on={explorerPrefs.view === 'grid'}
    {@attach shortcuts.tip('Grid', 'explorer.grid')}
    aria-label="Grid"
    aria-pressed={explorerPrefs.view === 'grid'}
    onclick={() => explorerPrefs.show('grid')}>{@render glyph(LayoutGrid)}</button
  >
  <button
    class="orden-glyph"
    class:is-on={explorerPrefs.view === 'columns'}
    {@attach shortcuts.tip('Columns', 'explorer.columns')}
    aria-label="Columns"
    aria-pressed={explorerPrefs.view === 'columns'}
    onclick={() => explorerPrefs.show('columns')}>{@render glyph(Columns)}</button
  >
  <button
    class="orden-glyph"
    class:is-on={explorerPrefs.hidden}
    {@attach shortcuts.tip('Hidden files', 'explorer.hidden')}
    aria-label="Hidden files"
    aria-pressed={explorerPrefs.hidden}
    onclick={() => explorerPrefs.toggleHidden()}>{@render glyph(explorerPrefs.hidden ? Eye : EyeOff)}</button
  >
  <button
    class="orden-glyph"
    class:is-on={explorerPrefs.places}
    title="Places"
    aria-label="Places"
    aria-pressed={explorerPrefs.places}
    onclick={() => explorerPrefs.togglePlaces()}>{@render glyph(PanelLeft)}</button
  >
  <button
    class="orden-glyph"
    class:is-on={explorerPrefs.preview}
    {@attach shortcuts.tip('Preview', 'explorer.preview')}
    aria-label="Preview"
    aria-pressed={explorerPrefs.preview}
    onclick={() => explorerPrefs.togglePreview()}>{@render glyph(PanelRight)}</button
  >
  {#if explorerOn()}
    <TurnButton
      label={turnLabel(view.tab)}
      tip={shortcuts.tip(turnLabel(view.tab), 'tab.flip')}
      onclick={() => turnTab(view.tab)}
    />
  {/if}
</div>

<style>
  .bar {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-1) var(--space-2);
    border-bottom: 1px solid var(--line);
  }
  .crumbs,
  .path {
    flex: 1;
    min-width: 0;
  }
  .filter {
    flex: 0 1 12rem;
    min-width: 6rem;
  }
  .crumbs {
    display: flex;
    align-items: center;
    height: var(--row-height);
    overflow: hidden;
    direction: ltr;
  }
  .crumb {
    flex: none;
    max-width: 16rem;
    padding: 0 var(--space-2);
    height: 100%;
    overflow: hidden;
    border: none;
    border-radius: var(--radius-row);
    background: none;
    color: var(--muted-strong);
    font: inherit;
    font-size: var(--text-sm);
    text-overflow: ellipsis;
    white-space: nowrap;
    unicode-bidi: isolate;
  }
  @media (hover: hover) {
    .crumb:hover {
      background: var(--surface-hover);
      color: var(--text-strong);
    }
  }
  .crumb:active {
    background: var(--surface-press);
  }
  .crumb.is-here {
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  .step {
    flex: none;
    color: var(--faint);
  }
  .past {
    flex: 1;
    align-self: stretch;
    min-width: var(--space-6);
    border: none;
    background: none;
    cursor: text;
  }
</style>
