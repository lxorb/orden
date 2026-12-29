<script lang="ts">
  import { quietly } from '../../ui-kit/src/api'
  import type { Tab } from '../../documents/src/api'
  import { TAB_KINDS } from '../../tab-kinds/src/api'
  import { SvelteSet } from 'svelte/reactivity'
  import { without } from '../../graph/src/api'
  import { links } from '../../link-index/src/api'
  import { workspace } from '../../workspace/src/api'
  import { drawnAs, tabSurfaces } from '../../surfaces/src/api'
  import { faces } from './faces.svelte'
  import { snapshotFrom } from './mirror'

  const {
    tabs,
    width,
    height,
  }: {
    tabs: readonly Tab[]
    width: number
    height: number
  } = $props()
  const SETTLED = 250
  const SOONEST = 800
  const LONGEST = 2500
  const tried = new SvelteSet<string>()
  const STALE = 5 * 60_000
  const since = Date.now()
  const asks = (tab: Tab) => TAB_KINDS[tab.kind].preview === 'drawn' && !tried.has(tab.id)
  const next = $derived(
    tabs.find((tab) => asks(tab) && !faces.of(tab.id)) ??
      tabs.find((tab) => asks(tab) && (faces.of(tab.id)?.at ?? 0) < since - STALE) ??
      null,
  )
  let current = $state<Tab | null>(null)
  let stage = $state<HTMLElement>()
  $effect(() => {
    const one = next
    if (current || !one) return
    tried.add(one.id)
    current = one
  })
  $effect(() => {
    const tab = current
    const node = stage
    if (!tab || !node) return
    let quiet: ReturnType<typeof setTimeout> | undefined
    const begun = performance.now()
    const done = () => {
      watching.disconnect()
      clearTimeout(quiet)
      clearTimeout(cap)
      if (current !== tab) return
      const box = new DOMRect(0, 0, width, height)
      if (node.childElementCount) faces.drew(tab, snapshotFrom(node, box)())
      current = null
    }
    const settle = () => {
      clearTimeout(quiet)
      const since = performance.now() - begun
      quiet = setTimeout(done, since > LONGEST ? 0 : Math.max(SETTLED, SOONEST - since))
    }
    const watching = new MutationObserver(settle)
    watching.observe(node, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    })
    const cap = setTimeout(done, LONGEST)
    settle()
    return () => {
      watching.disconnect()
      clearTimeout(quiet)
      clearTimeout(cap)
    }
  })
</script>

{#if current}
  <div class="offstage" style:width="{width}px" style:height="{height}px" inert aria-hidden="true">
    <div class="drawn" bind:this={stage}>
      {#key current.id}
        {@const as = drawnAs(current)}
        {#if as === 'graph'}
          {#await quietly(tabSurfaces.graph()) then Graph}<Graph
              graph={without(links.pictureOf(workspace.graphSettings.here.attachments), workspace.leftOut)}
              whole
              space={links.rootOf()}
              current={workspace.relativeNote}
              onopen={() => undefined}
              onescape={() => undefined}
            />{/await}
        {:else if as === 'chat'}
          {#await quietly(tabSurfaces.chat()) then ChatPanel}<ChatPanel wide tab={current} />{/await}
        {:else if as === 'todos'}
          {#await quietly(tabSurfaces.todos()) then TodosBoard}<TodosBoard />{/await}
        {:else if as === 'settings'}
          {#await quietly(tabSurfaces.settings()) then SettingsPanel}<SettingsPanel />{/await}
        {:else if as}
          {#await quietly(tabSurfaces[as]()) then Surface}<Surface tab={current} focused={false} />{/await}
        {/if}
      {/key}
    </div>
  </div>
{/if}

<style>
  .offstage {
    position: fixed;
    top: 0;
    left: -100000px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--content-ground, var(--bg));
    pointer-events: none;
  }
  .drawn {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }
</style>
