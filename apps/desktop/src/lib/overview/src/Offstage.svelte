<script lang="ts">
  import { quietly } from '../../ui-kit/src/api'
  import type { Tab } from '../../documents/src/api'
  import { TAB_KINDS } from '../../tab-kinds/src/api'
  import { SvelteSet } from 'svelte/reactivity'
  import { without } from '../../graph/src/api'
  import { links } from '../../link-index/src/api'
  import { workspace } from '../../workspace/src/api'
  import {
    askPanel,
    chatSurface,
    explorerSurface,
    graphSurface,
    pagesSurface,
    timeSurface,
    importSurface,
    settingsSurface,
    viewSurface,
  } from '../../surfaces/src/api'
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
        {#if current.kind === 'graph'}
          {#await quietly(graphSurface()) then Graph}<Graph
              graph={without(links.pictureOf(workspace.graphSettings.here.attachments), workspace.leftOut)}
              whole
              current={workspace.relativeNote}
              onopen={() => undefined}
              onescape={() => undefined}
            />{/await}
        {:else if current.kind === 'pdf'}
          {#await quietly(pagesSurface()) then Pages}<Pages tab={current} focused={false} />{/await}
        {:else if current.kind === 'view'}
          {#await quietly(viewSurface()) then ViewTab}<ViewTab tab={current} />{/await}
        {:else if current.kind === 'channel'}
          {#await quietly(chatSurface()) then ChatTab}<ChatTab tab={current} />{/await}
        {:else if current.kind === 'chat'}
          {#await quietly(askPanel()) then ChatPanel}<ChatPanel wide tab={current} />{/await}
        {:else if current.kind === 'explorer'}
          {#await quietly(explorerSurface()) then ExplorerTab}<ExplorerTab tab={current} focused={false} />{/await}
        {:else if current.kind === 'time'}
          {#await quietly(timeSurface()) then TimeTab}<TimeTab tab={current} />{/await}
        {:else if current.kind === 'import'}
          {#await quietly(importSurface()) then ImportTab}<ImportTab tab={current} />{/await}
        {:else if current.kind === 'settings'}
          {#await quietly(settingsSurface()) then SettingsPanel}<SettingsPanel />{/await}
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
