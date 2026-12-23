<script lang="ts">
  import FileText from 'lucide/dist/esm/icons/file-text.mjs'
  import Folder from 'lucide/dist/esm/icons/folder.mjs'
  import Box from 'lucide/dist/esm/icons/box.mjs'
  import SquareCheck from 'lucide/dist/esm/icons/square-check-big.mjs'
  import Undo from 'lucide/dist/esm/icons/undo-2.mjs'
  import { cubicOut } from 'svelte/easing'
  import { DIVIDER, longPress, menu, SEARCH_MARK, segmented, TRASH_X } from '../../ui-kit/src/api'
  import { Icon } from '../../glyphs/src/api'
  import { Mascot } from '../../mascot/src/api'
  import { relativeStep } from '../../ui-controls/src/api'
  import { dur, region, rowName, slide } from '../../platform/src/api'
  import { trash, type TrashItem } from '../../trash/src/api'
  import { settings } from './window.svelte'

  type Kind = TrashItem['kind']
  const DAY = 24 * 60 * 60 * 1000
  const SOON = 3
  const KINDS: { kind: Kind; label: string }[] = [
    { kind: 'note', label: 'Notes' },
    { kind: 'folder', label: 'Folders' },
    { kind: 'space', label: 'Spaces' },
  ]
  const MARKS = { note: FileText, folder: Folder, space: Box }
  $effect(() => {
    if (settings.open && settings.section === 'trash') void trash.load()
  })
  let query = $state('')
  let only = $state<Kind | null>(null)
  let chosen = $state<string[]>([])
  const kinds = $derived(KINDS.filter((one) => trash.items.some((item) => item.kind === one.kind)))
  const shown = $derived.by(() => {
    const words = query.trim().toLowerCase()
    return trash.items.filter(
      (item) =>
        (only === null || item.kind === only) &&
        (!words || `${item.name} ${item.detail}`.toLowerCase().includes(words)),
    )
  })
  const groups = $derived.by(() => {
    const now = new Date()
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    const named = (at: number) =>
      at >= start ? 'Today' : at >= start - DAY ? 'Yesterday' : at >= start - 6 * DAY ? 'Last 7 days' : 'Earlier'
    const out: { name: string; items: TrashItem[] }[] = []
    for (const item of shown) {
      const name = named(item.deletedAt)
      const last = out.at(-1)
      if (last?.name === name) last.items.push(item)
      else out.push({ name, items: [item] })
    }
    return out
  })
  const picked = $derived(shown.filter((item) => chosen.includes(item.id)))
  const every = $derived(shown.length > 0 && picked.length === shown.length)
  $effect(() => {
    const here = new Set(trash.items.map((item) => item.id))
    if (chosen.some((id) => !here.has(id))) chosen = chosen.filter((id) => here.has(id))
  })
  const relative = $derived(new Intl.RelativeTimeFormat(region(), { numeric: 'auto' }))
  function ago(at: number): string {
    const step = relativeStep(Date.now() - at)
    return relative.format(step.value, step.unit)
  }
  const daysLeft = (item: TrashItem) => Math.max(1, Math.ceil((item.purgeAt - Date.now()) / DAY))
  function pick(item: TrashItem, on: boolean) {
    chosen = on ? [...chosen, item.id] : chosen.filter((id) => id !== item.id)
  }
  function pickAll(on: boolean) {
    chosen = on ? shown.map((item) => item.id) : []
  }
  async function restoreChosen() {
    if (await trash.restore(...picked)) chosen = []
  }
  async function purgeChosen() {
    await trash.purge(...picked)
  }
  function pullsAtEnd(node: HTMLElement) {
    let near = false
    const pull = async () => {
      while (near && (await trash.more()));
    }
    const watcher = new IntersectionObserver(
      (entries) => {
        near = entries.some((one) => one.isIntersecting)
        void pull()
      },
      { rootMargin: '0px 0px 50% 0px' },
    )
    watcher.observe(node)
    return { destroy: () => watcher.disconnect() }
  }
  function more(event: MouseEvent, item: TrashItem) {
    event.preventDefault()
    const on = chosen.includes(item.id)
    menu.show(event, [
      {
        label: 'Restore',
        icon: Undo,
        disabled: trash.busy || !trash.restorable(item),
        run: () => void trash.restore(item),
      },
      { label: on ? 'Deselect' : 'Select', icon: SquareCheck, run: () => pick(item, !on) },
      DIVIDER,
      { label: 'Delete forever', icon: TRASH_X, danger: true, disabled: trash.busy, run: () => void trash.purge(item) },
    ])
  }
</script>

{#snippet row(item: TrashItem)}
  {@const left = daysLeft(item)}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="orden-setting row"
    oncontextmenu={(event) => more(event, item)}
    use:longPress={(event) => more(event, item)}
    transition:slide={{ duration: dur(180), easing: cubicOut }}
  >
    <input
      type="checkbox"
      class="orden-checkbox"
      aria-label="Select {item.name}"
      checked={chosen.includes(item.id)}
      onchange={(event) => pick(item, event.currentTarget.checked)}
    />
    <span class="orden-setting-mark" aria-hidden="true"><Icon icon={null} fallback={MARKS[item.kind]} /></span>
    <span class="name">
      <span class="title">{rowName(item.name, item.kind !== 'note')}</span>
      <small class="facts">
        {#if item.detail}<span class="where">{item.detail}</span>{/if}
        <span>{item.by ? `Deleted ${ago(item.deletedAt)} by ${item.by}` : `Deleted ${ago(item.deletedAt)}`}</span>
        {#if item.source === 'device'}<span>On this device</span>{/if}
        {#if left <= SOON}<span class="soon">{left === 1 ? 'Gone tomorrow' : `Gone in ${left} days`}</span>{/if}
      </small>
    </span>
    <span class="acts">
      <button
        class="orden-chip"
        disabled={trash.busy || !trash.restorable(item)}
        onclick={() => void trash.restore(item)}>Restore</button
      >
      <button class="orden-chip is-danger forever" disabled={trash.busy} onclick={() => void trash.purge(item)}
        >Delete forever</button
      >
    </span>
  </div>
{/snippet}

{#if trash.error}
  <p class="hint bad">{trash.error}</p>
{/if}

{#if trash.loaded && !trash.error && !trash.items.length && trash.next === null}
  <div class="card">
    <div class="empty">
      <Mascot mood="bored" size={40} />
      <p class="said">Nothing deleted lately</p>
    </div>
  </div>
{:else if trash.items.length}
  {#if picked.length}
    <div class="tools picking" role="toolbar" aria-label="Selected items">
      <input
        type="checkbox"
        class="orden-checkbox"
        aria-label={every ? 'Deselect all' : 'Select all'}
        checked={every}
        indeterminate={!every}
        onchange={(event) => pickAll(event.currentTarget.checked)}
      />
      <span class="count">{picked.length} selected</span>
      <span class="acts chosen">
        <button class="orden-chip" disabled={trash.busy} onclick={() => void restoreChosen()}>Restore</button>
        <button class="orden-chip is-danger" disabled={trash.busy} onclick={() => void purgeChosen()}
          >Delete forever</button
        >
      </span>
      <button class="orden-chip is-quiet cancel" onclick={() => pickAll(false)}>Cancel</button>
    </div>
  {:else}
    <div class="tools">
      <label class="orden-field search">
        <svg class="orden-field-mark" viewBox="0 0 13 13"><path d={SEARCH_MARK} /></svg>
        <input
          type="search"
          bind:value={query}
          placeholder="Search recently deleted"
          aria-label="Search recently deleted"
          spellcheck="false"
          autocapitalize="off"
          autocomplete="off"
        />
      </label>
      {#if kinds.length > 1}
        <div class="orden-segmented has-names kinds" role="radiogroup" aria-label="Show" use:segmented>
          <button
            type="button"
            role="radio"
            aria-checked={only === null}
            class:on={only === null}
            onclick={() => (only = null)}>All</button
          >
          {#each kinds as one (one.kind)}
            <button
              type="button"
              role="radio"
              aria-checked={only === one.kind}
              class:on={only === one.kind}
              onclick={() => (only = one.kind)}>{one.label}</button
            >
          {/each}
        </div>
      {/if}
      {#if !query.trim() && only === null}
        <button class="orden-chip is-danger" disabled={trash.busy} onclick={() => void trash.empty()}>Delete all</button
        >
      {/if}
    </div>
  {/if}

  {#each groups as group (group.name)}
    <h3>{group.name}</h3>
    <div class="card">
      {#each group.items as item (item.id)}
        {@render row(item)}
      {/each}
    </div>
  {:else}
    <div class="card">
      <div class="empty">
        <p class="said">Nothing matches</p>
        <p class="hint">Try another word{only ? ' or show all' : ''}.</p>
      </div>
    </div>
  {/each}
{/if}
{#if trash.next !== null}
  <div class="end" use:pullsAtEnd></div>
{/if}

<style>
  .end {
    height: 1px;
  }
  .hint {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--muted);
    line-height: 1.5;
  }
  .hint.bad {
    color: var(--danger);
  }
  .card {
    display: flex;
    flex-direction: column;
    width: 100%;
  }
  .tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
    min-height: calc(var(--row-height) + 6px);
  }
  .search {
    flex: 1 1 14rem;
    width: auto;
  }
  .kinds {
    flex: none;
  }
  .picking {
    padding: 0 var(--space-2) 0 var(--space-5);
    border: 1px solid var(--accent);
    border-radius: var(--radius-lg);
    background: var(--accent-soft);
  }
  :global(.sheet.phone) .picking {
    padding: var(--space-2) var(--space-2) var(--space-3) var(--touch-pad);
  }
  :global(.sheet.phone) .count {
    flex: 1;
  }
  :global(.sheet.phone) .chosen {
    order: 1;
    flex: 1 0 100%;
    flex-wrap: nowrap;
    padding-inline-end: var(--space-1);
  }
  :global(.sheet.phone) .chosen .orden-chip {
    flex: 1;
  }
  .count {
    margin-inline-end: auto;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--text-strong);
  }
  .picking input:indeterminate {
    background: var(--accent);
    border-color: var(--accent);
  }
  .picking input:indeterminate::after {
    content: '';
    position: absolute;
    inset-inline: 3px;
    top: 5.5px;
    height: 2px;
    border-radius: 1px;
    background: var(--accent-ink);
  }
  .picking input,
  .row input {
    flex: none;
    margin: 0;
  }
  :global(.sheet.phone) .forever {
    display: none;
  }
  .row .name {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .facts {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--space-3);
    font-size: var(--text-xs);
    font-weight: 400;
    color: var(--muted);
  }
  .where {
    color: var(--muted-strong);
    overflow-wrap: anywhere;
  }
  .soon {
    color: var(--danger);
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-6) var(--space-4);
    text-align: center;
  }
  .empty .said {
    margin: var(--space-2) 0 0;
    font-family: var(--font-ui);
    font-size: var(--text-row);
    font-weight: var(--weight-strong);
    color: var(--text-strong);
  }
</style>
