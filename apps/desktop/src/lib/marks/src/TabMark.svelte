<script lang="ts">
  import LoaderCircle from 'lucide/dist/esm/icons/loader-circle.mjs'
  import { agentMarks, workspace } from '../../workspace/src/api'
  import { siteMark, wearsChosen } from './chosen-icon'
  import { importMark, terminalMark } from './file-mark'
  import FileMark from './FileMark.svelte'
  import { waits } from './waits'
  import { inkOf } from '../../glyphs/src/api'
  import { ASK_MARK, UnreadDot } from '../../ui-kit/src/api'
  import { webPages, type WebPageSeen } from '@orden/contracts'
  import { readWebFile } from '@orden/scan/shortcut'
  import type { Tab } from '../../documents/src/api'
  import { isTodos, TAB_KINDS } from '../../tab-kinds/src/api'

  const { tab, large = false }: { tab: Tab; large?: boolean } = $props()
  const traits = $derived(TAB_KINDS[tab.note.wants])
  const mark = $derived(isTodos(tab) ? 'todos' : traits.mark)
  const page = $derived<WebPageSeen | null>(mark === 'web' ? webPages().of(tab.id) : null)
  const file = $derived(page && tab.path !== null ? readWebFile(tab.path, tab.doc) : null)
  const found = $derived(
    page && !wearsChosen(tab.path) ? siteMark(page.icon, page.url ?? tab.address ?? file?.url, file?.icon) : null,
  )
  const worn = $derived(agentMarks.on[tab.id] ?? null)
  const opened = $derived(tab.id in agentMarks.opened)
  const front = $derived(workspace.showing(tab.paneId)?.id === tab.id)
  $effect(() => {
    if (!opened || !front) return
    agentMarks.opened = Object.fromEntries(Object.entries(agentMarks.opened).filter(([id]) => id !== tab.id))
  })
  let broken = $state(false)
  $effect(() => {
    if (found) broken = false
  })
</script>

<span class="marked">
  {#if worn}
    <span
      class="mark agent"
      class:turning={!worn.stopped}
      class:resting={worn.stopped}
      style:--agent={worn.colour}
      aria-hidden="true"
    >
      <svg class="orden-stroked" viewBox="0 0 13 13"><path d={ASK_MARK} /></svg>
    </span>
  {:else if opened && !front}
    <span class="mark agent resting" aria-hidden="true">
      <svg class="orden-stroked" viewBox="0 0 13 13"><path d={ASK_MARK} /></svg>
    </span>
  {:else if page?.loading}
    <span class="mark quiet turning" aria-hidden="true">
      <svg class="orden-stroked" viewBox="0 0 24 24">
        {#each LoaderCircle as [tag, attrs], index (index)}
          <svelte:element this={tag} {...attrs} />
        {/each}
      </svg>
    </span>
  {:else if found && !broken}
    <span class="mark" aria-hidden="true">
      <img
        src={found}
        data-ink={inkOf(found, !tab.inPrivate)}
        alt=""
        draggable="false"
        onerror={() => (broken = true)}
      />
    </span>
  {:else if tab.kind === 'import'}
    {#await importMark()}
      <FileMark mark="import" />
    {:then Mark}
      <Mark {tab} />
    {:catch}
      <FileMark mark="import" />
    {/await}
  {:else if traits.liveMark}
    {#await terminalMark()}
      <FileMark mark="terminal" />
    {:then Mark}
      <Mark {tab} />
    {:catch}
      <FileMark mark="terminal" />
    {/await}
  {:else}
    <FileMark
      {mark}
      path={tab.path ?? undefined}
      url={page ? (page.url ?? tab.address ?? file?.url ?? undefined) : undefined}
    />
  {/if}
  {#if !large && waits(tab)}<UnreadDot onIcon />{/if}
</span>

<style>
  .marked {
    position: relative;
    display: flex;
    flex: none;
  }
  .mark {
    display: block;
    width: var(--icon-md);
    height: var(--icon-md);
    flex: none;
  }
  img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .quiet {
    opacity: 0.8;
  }
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .turning svg {
    stroke-width: 1.6;
    animation: turn 1s linear infinite;
  }
  .agent svg {
    fill: var(--agent);
    stroke: var(--agent);
    stroke-width: 0.6;
    transition:
      fill var(--dur-base) var(--ease-out),
      stroke var(--dur-base) var(--ease-out);
  }
  .agent.resting svg {
    fill: var(--muted);
    stroke: var(--muted);
  }
  @media (prefers-reduced-motion: reduce) {
    .turning svg {
      animation: none;
      opacity: 0.6;
    }
  }
  @keyframes turn {
    to {
      transform: rotate(1turn);
    }
  }
</style>
