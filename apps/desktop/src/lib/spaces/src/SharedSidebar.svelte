<script lang="ts">
  import type { Component } from 'svelte'
  import { account, type SharedItem, type SharedTreeNote } from '../../accounts/src/api'
  import { holding, type SharedRow, sharedRows } from './shared-rows'
  import { fileMark, FileMark } from '../../marks/src/api'
  import { joining, sharedWithYou } from '../../sharing/src/api'
  import { roving, viewport } from '../../ui-kit/src/api'
  import { workspace } from '../../workspace/src/api'

  const { toggle: Toggle }: { toggle: Component<{ shows: boolean; flip: () => void }> } = $props()
  const drawer = $derived(viewport.drawer || viewport.narrow)
  let open = $state(!(viewport.drawer || viewport.narrow))
  const current = $derived(workspace.active?.note.shared ?? null)
  const root = $derived(current ? sharedWithYou.rootOf(current) : null)
  const tree = $derived(root ? sharedWithYou.trees[root.id] : undefined)
  let opened = $state<string[]>([])
  let shut = $state<string[]>([])
  const leading = $derived(tree && current ? holding(tree, current) : [])
  const isOpen = (key: string) => !shut.includes(key) && (opened.includes(key) || leading.includes(key))
  const rows = $derived(tree ? sharedRows(tree, isOpen) : [])
  const every = $derived(tree ? sharedRows(tree, () => true) : [])
  $effect(() => {
    const link = joining.link
    if (!link || !current || root?.id !== link.root) return
    const path = current === link.root ? `/join/${link.token}` : `/join/${link.token}/${current}`
    if (location.pathname !== path) history.replaceState(history.state, '', path)
  })
  function fold(key: string) {
    const now = isOpen(key)
    opened = now ? opened.filter((one) => one !== key) : [...opened, key]
    shut = now ? [...shut, key] : shut.filter((one) => one !== key)
  }
  function home() {
    if (root) for (const one of [root.id, ...every.map((row) => row.id)]) if (one) workspace.closeShared(one)
    joining.dismiss()
  }
  function shown() {
    if (drawer) open = false
  }
  function openRoot(item: SharedItem) {
    shown()
    void sharedWithYou.open(item)
  }
  function choose(item: SharedItem, row: SharedRow) {
    if (row.note) openNote(item, row.note)
    else fold(row.key)
  }
  function openNote(item: SharedItem, note: SharedTreeNote) {
    shown()
    void sharedWithYou.openBelow(item, note, (name, bytes, mime) => workspace.keepFile(name, bytes, mime))
  }
</script>

{#snippet back()}
  {#if account.user}
    <button class="orden-button is-quiet back" data-back-home onclick={home}>Back to my space</button>
  {/if}
{/snippet}

{#if root && every.length}
  <div class="shared-sidebar" class:open class:drawer data-shared-sidebar>
    {#if open && drawer}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="orden-scrim" onclick={() => (open = false)}></div>
    {/if}
    <aside aria-label={root.name} inert={!open} data-covers>
      <div class="head">
        {#if open}
          <Toggle shows={open} flip={() => (open = !open)} />
          {@render back()}
        {/if}
      </div>
      <nav class="rows" aria-label="Shared notes" use:roving={{ current: '.is-on' }}>
        <button
          class="orden-row"
          class:is-on={current === root.id}
          aria-current={current === root.id ? 'page' : undefined}
          title={root.name}
          onclick={() => openRoot(root)}
        >
          <FileMark mark={fileMark(root.path)} />
          <span class="orden-row-label" dir="auto">{root.name}</span>
        </button>
        {#each rows as row (row.key)}
          <button
            class="orden-row below"
            class:is-on={!!row.id && current === row.id}
            class:is-quiet={!row.id}
            aria-current={row.id && current === row.id ? 'page' : undefined}
            aria-expanded={row.nests ? isOpen(row.key) : undefined}
            title={row.name}
            style:--depth={row.depth}
            onclick={() => choose(root, row)}
          >
            {#if row.nests}
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <span
                class="fold"
                class:open={isOpen(row.key)}
                onclick={(event) => {
                  event.stopPropagation()
                  fold(row.key)
                }}
              >
                <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4.5 3l3 3-3 3" /></svg>
              </span>
            {/if}
            <FileMark mark={row.mark ? fileMark(row.mark) : 'file'} />
            <span class="orden-row-label" dir="auto">{row.name}</span>
          </button>
        {/each}
      </nav>
    </aside>
    {#if !open}
      <div class="corner" data-covers>
        <Toggle shows={open} flip={() => (open = !open)} />
        {@render back()}
      </div>
    {/if}
  </div>
{:else if root && account.user}
  <div class="corner alone" data-covers>{@render back()}</div>
{/if}

<style>
  .shared-sidebar {
    position: relative;
    flex: none;
    display: flex;
    min-height: 0;
    width: var(--sidebar-width);
    transition: width var(--dur-base) var(--ease-out);
    --scrim-z: var(--z-drawer);
  }
  .shared-sidebar:not(.open) {
    width: 0;
  }
  aside {
    flex: none;
    display: flex;
    flex-direction: column;
    width: var(--sidebar-width);
    min-height: 0;
    padding-top: var(--inset-top);
    padding-inline-start: var(--inset-left);
    border-inline-end: 1px solid var(--chrome-seam);
    background: var(--side-ground, var(--side-bar-bg-color));
    transition: transform var(--dur-base) var(--ease-out);
  }
  .shared-sidebar:not(.open) aside {
    visibility: hidden;
    transform: translateX(-100%);
    transition:
      transform var(--dur-base) var(--ease-out),
      visibility 0s var(--dur-base);
  }
  .drawer {
    width: 0;
  }
  .drawer aside {
    position: fixed;
    inset-block: 0;
    inset-inline-start: 0;
    z-index: var(--z-drawer);
    width: min(var(--sidebar-width), 85vw);
    padding-bottom: var(--inset-bottom);
    box-shadow: var(--shadow-lg);
    background:
      linear-gradient(var(--side-ground), var(--side-ground)),
      linear-gradient(var(--chrome-ground), var(--chrome-ground)), var(--bg);
  }
  .head {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-height: var(--header-height);
    padding: 0 var(--space-1);
  }
  .rows {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    display: flex;
    flex-direction: column;
    padding: 0 var(--space-1) var(--space-2);
  }
  .below {
    position: relative;
    padding-inline-start: calc(var(--row-pad) + var(--depth, 1) * var(--row-indent));
  }
  .fold {
    position: absolute;
    inset-inline-start: calc(var(--row-pad) + (var(--depth, 1) - 1) * var(--row-indent) - 2px);
    display: grid;
    place-items: center;
    width: var(--row-indent);
    height: 100%;
    color: var(--muted);
  }
  .fold svg {
    width: 10px;
    height: 10px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
    transition: rotate var(--dur-fast) var(--ease-out);
  }
  .fold.open svg {
    rotate: 90deg;
  }
  .corner {
    position: absolute;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    top: calc(var(--inset-top) + (var(--header-height) - var(--leave-size)) / 2);
    inset-inline-start: calc(var(--inset-left) + var(--space-1));
    z-index: var(--z-float);
  }
  .drawer .corner,
  .corner.alone {
    position: fixed;
  }
  .back {
    white-space: nowrap;
  }
  button:focus-visible {
    outline-offset: -1px;
  }
</style>
