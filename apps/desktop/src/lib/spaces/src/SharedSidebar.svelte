<script lang="ts">
  import type { Component } from 'svelte'
  import ArrowLeft from 'lucide/dist/esm/icons/arrow-left.mjs'
  import { account } from '../../accounts/src/api'
  import { forget, keep, type KeyFor, storedText } from '../../platform/src/api'
  import { joining, sharedName } from '../../sharing/src/api'
  import { Glyph } from '../../ui-controls/src/api'
  import { SideColumn, viewport } from '../../ui-kit/src/api'
  import { workspace } from '../../workspace/src/api'
  import { SharedHost } from './shared-host.svelte'
  import { treeView } from './tree-view.svelte'

  const { toggle: Toggle }: { toggle: Component<{ shows: boolean; flip: () => void }> } = $props()
  const sideOf = (id: string): KeyFor<'orden:shared-side'> => `orden:shared-side:${id}`
  const BACK = 'Back to my space'
  const narrow = $derived(viewport.drawer || !workspace.hasRoom('left'))
  const short = $derived(viewport.touch || narrow)
  const host = new SharedHost({ chosen: () => (drawn = false) })
  const current = $derived(workspace.active?.note.shared ?? null)
  const root = $derived(host.item)
  const entries = $derived(host.entries)
  let drawn = $state(false)
  let wide = $state(0)
  let chosen = $state<Record<string, boolean>>({})
  const open = $derived(narrow ? drawn : !!root && (chosen[root.id] ?? storedText(sideOf(root.id)) !== 'shut'))
  function show(to: boolean) {
    if (narrow) drawn = to
    else if (root) {
      chosen = { ...chosen, [root.id]: to }
      if (to) forget(sideOf(root.id))
      else keep(sideOf(root.id), 'shut')
    }
  }
  const cornered = $derived(!!root && (entries?.shared ? narrow || !open : !!account.user))
  $effect(() => {
    if (!cornered || !wide) return
    const { style } = document.documentElement
    style.setProperty('--corner-start', `calc(var(--space-1) + ${wide}px)`)
    return () => style.removeProperty('--corner-start')
  })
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
    <button
      class="back {short ? 'orden-glyph' : 'orden-button is-quiet'}"
      data-back-home
      data-float
      title={short ? BACK : undefined}
      aria-label={BACK}
      onclick={home}
      >{#if short}<Glyph node={ArrowLeft} />{:else}{BACK}{/if}</button
    >
  {/if}
{/snippet}

{#if root && entries?.shared}
  <div class="shared-sidebar" data-shared-sidebar>
    <SideColumn label={sharedName(root)} {open} over={open && narrow} onclose={() => show(false)}>
      <div class="head">
        {#if open}
          <Toggle shows={open} flip={() => show(!open)} />
          {@render back()}
        {/if}
      </div>
      <div class="rows">
        {#if Tree}<Tree tree={entries.top} {host} />{/if}
      </div>
    </SideColumn>
    {#if !open}
      <div class="corner" data-covers bind:offsetWidth={wide}>
        <Toggle shows={open} flip={() => show(!open)} />
        {@render back()}
      </div>
    {/if}
  </div>
{:else if root && account.user}
  <div class="corner" data-covers bind:offsetWidth={wide}>{@render back()}</div>
{/if}

<style>
  .shared-sidebar {
    display: contents;
  }
  .head {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-height: var(--header-height);
    padding: var(--inset-top) var(--space-1) 0 calc(var(--inset-left) + var(--space-1));
  }
  .rows {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 0 var(--space-1) calc(var(--inset-bottom) + var(--space-4)) calc(var(--inset-left) + var(--space-1));
  }
  .corner {
    position: fixed;
    display: flex;
    align-items: center;
    gap: var(--space-1);
    top: var(--inset-top);
    height: max(44px, var(--header-height));
    inset-inline-start: calc(var(--inset-left) + var(--space-1));
    z-index: var(--z-float);
    pointer-events: none;
  }
  .corner > :global(*) {
    pointer-events: auto;
  }
  .back {
    --mark: var(--icon-lg);
    white-space: nowrap;
  }
</style>
