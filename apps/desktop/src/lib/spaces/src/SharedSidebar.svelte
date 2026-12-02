<script lang="ts">
  import type { Component } from 'svelte'
  import { account } from '../../accounts/src/api'
  import { forget, keep, storedText } from '../../platform/src/api'
  import { joining, sharedWithYou } from '../../sharing/src/api'
  import { viewport } from '../../ui-kit/src/api'
  import { workspace } from '../../workspace/src/api'
  import { sharedEntries } from './shared-entries'
  import { SharedHost } from './shared-host.svelte'
  import { treeView } from './tree-view.svelte'

  const { toggle: Toggle }: { toggle: Component<{ shows: boolean; flip: () => void }> } = $props()
  const SIDE = 'orden:shared-side:'
  const drawer = $derived(viewport.drawer || viewport.narrow)
  const current = $derived(workspace.active?.note.shared ?? null)
  const root = $derived(current ? sharedWithYou.rootOf(current) : null)
  let drawn = $state(false)
  let chosen = $state<Record<string, boolean>>({})
  const open = $derived(drawer ? drawn : !!root && (chosen[root.id] ?? storedText(SIDE + root.id) !== 'shut'))
  function show(to: boolean) {
    if (drawer) drawn = to
    else if (root) {
      chosen = { ...chosen, [root.id]: to }
      if (to) forget(SIDE + root.id)
      else keep(SIDE + root.id, 'shut')
    }
  }
  const tree = $derived(root ? sharedWithYou.trees[root.id] : undefined)
  const entries = $derived(root && tree ? sharedEntries(root, tree) : null)
  const host = new SharedHost(
    () => root,
    () => entries,
    false,
    () => {
      if (drawer) drawn = false
    },
  )
  const Tree = $derived(treeView.shown)
  $effect(() => {
    const link = joining.link
    if (!link || !current || root?.id !== link.root) return
    const path = current === link.root ? `/join/${link.token}` : `/join/${link.token}/${current}`
    if (location.pathname !== path) history.replaceState(history.state, '', path)
  })
  function home() {
    if (root) for (const one of [root.id, ...(entries?.paths.keys() ?? [])]) workspace.closeShared(one)
    joining.dismiss()
  }
</script>

{#snippet back()}
  {#if account.user}
    <button class="orden-button is-quiet back" data-back-home onclick={home}>Back to my space</button>
  {/if}
{/snippet}

{#if root && entries?.shared}
  <div class="shared-sidebar" class:open class:drawer data-shared-sidebar>
    {#if open && drawer}
      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
      <div class="orden-scrim" onclick={() => show(false)}></div>
    {/if}
    <aside aria-label={root.name} inert={!open} data-covers>
      <div class="head">
        {#if open}
          <Toggle shows={open} flip={() => show(!open)} />
          {@render back()}
        {/if}
      </div>
      <div class="rows">
        {#if Tree && entries}<Tree tree={entries.top} {host} />{/if}
      </div>
    </aside>
    {#if !open}
      <div class="corner" data-covers>
        <Toggle shows={open} flip={() => show(!open)} />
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
    padding: 0 var(--space-1) var(--space-4);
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
</style>
