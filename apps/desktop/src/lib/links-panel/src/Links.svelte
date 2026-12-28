<script lang="ts">
  import { HERE, type OpenHow } from '@orden/contracts'
  import { untrack } from 'svelte'
  import { neighbourhood, type NoteGraph, without } from '../../graph/src/api'
  import { Mascot } from '../../mascot/src/api'
  import { account } from '../../accounts/src/api'
  import { chatsOn } from '../../gates/src/api'
  import { chatLinks, graphSurface } from '../../surfaces/src/api'
  import { Unloaded } from '../../ui-kit/src/api'
  import { links, type Outgoing, type Reference } from '../../link-index/src/api'
  import { insideSpace, loadedFor } from '../../platform/src/api'
  import { workspace, howFor, tabAsk } from '../../workspace/src/api'
  import HitList from './HitList.svelte'

  const {
    shown,
    ongoto,
    graph = false,
    depth = 1,
    onlist,
  }: {
    shown: boolean
    ongoto?: ((line: number) => void) | undefined
    graph?: boolean
    depth?: number
    onlist?: (() => void) | undefined
  } = $props()
  const NOTHING: NoteGraph = { nodes: [], edges: [] }
  const path = $derived(workspace.panelTab?.path ?? null)
  const root = $derived(workspace.activeSpace?.root ?? null)
  const backlinks = $derived.by(() => (path ? links.backlinks(path) : []))
  const outgoing = $derived.by(() => (path ? links.outgoing(path) : []))
  const attachments = $derived(workspace.graphSettings.here.attachments)
  const around = $derived.by(() => {
    const centre = workspace.panelNote
    if (centre === null) return NOTHING
    const left = workspace.leftOut.filter((one) => centre !== one && !centre.startsWith(`${one}/`))
    return neighbourhood(without(links.pictureOf(attachments), left), centre, depth)
  })
  const follows = (_value: unknown) => undefined
  let last: readonly unknown[] = []
  const others = $derived.by(() => {
    follows(links.version)
    const now = path ? links.allBut(path) : []
    return (last = now.length === last.length && now.every((one, at) => one === last[at]) ? last : now)
  })
  const read = loadedFor(
    () => {
      follows(links.version)
      return root && path ? [links.locksSeen(), path, ...links.saidAs(path)].join('\n') : null
    },
    () => {
      follows(others)
      return untrack(() => links.unlinked(path ?? '', root ?? ''))
    },
    () => shown && !graph,
  )
  const mentions = $derived(read.now?.value ?? [])
  async function openAt(reference: Reference, press: MouseEvent) {
    if (!root) return
    const ask = tabAsk(press)
    const path = insideSpace(root, reference.path)
    await workspace.open(path, howFor(ask))
    if (ask !== 'behind') workspace.goto = { path, line: reference.line }
  }
  async function openTarget(link: Reference | Outgoing, press: MouseEvent) {
    if (!('to' in link) || !root) return
    if (link.to) await workspace.openEntry(insideSpace(root, link.to), howFor(tabAsk(press)))
    else if (tabAsk(press) === 'plain') {
      const tab = workspace.panelTab
      if (tab && tab.id !== workspace.activeTabId) workspace.activate(tab.id)
      ongoto?.(link.line)
    }
  }
</script>

{#if !path}
  <p class="empty-text">No note is open</p>
{:else if graph}
  {#await graphSurface() then Graph}
    <Graph
      graph={around}
      current={workspace.panelNote}
      onopen={(target: string, how: OpenHow) => workspace.openRelative(target, how, HERE)}
      onescape={() => onlist?.()}
    />
  {:catch}
    <Unloaded />
  {/await}
{:else}
  {@render heading('Backlinks', backlinks.length)}
  {#if backlinks.length}
    {@render hits(backlinks)}
  {:else}
    <div class="found">
      <Mascot mood="bored" size={28} />
      <p class="empty-text">Nothing links here yet</p>
    </div>
  {/if}

  {@render heading('Links out', outgoing.length)}
  {#if outgoing.length}
    <HitList rows={outgoing} onpick={openTarget} />
  {:else}
    <p class="empty-text">This note links nowhere yet</p>
  {/if}

  {#if mentions.length}
    {@render heading('Mentions', mentions.length)}
    {@render hits(mentions)}
  {/if}

  {#if account.me && chatsOn()}
    {#await chatLinks() then ChatLinks}
      <ChatLinks {path} {shown} />
    {:catch}
      <Unloaded />
    {/await}
  {/if}

  {#if links.scanning}
    <p class="empty-text">Reading the space…</p>
  {/if}
{/if}

{#snippet heading(word: string, count: number)}
  <p class="orden-section">{word}<span>{count}</span></p>
{/snippet}

{#snippet hits(rows: readonly Reference[])}
  <HitList {rows} onpick={openAt} />
{/snippet}

<style>
  .empty-text {
    margin: var(--space-1) var(--row-pad) 0;
    font-size: var(--text-row);
    color: var(--muted);
  }
  :global([data-touch]) .empty-text {
    font-size: var(--text-base);
  }
  .found {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-2);
  }
  .found .empty-text {
    margin: 0;
  }
</style>
