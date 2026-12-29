<script lang="ts">
  import Glyph from './Glyph.svelte'
  import { onMount } from 'svelte'
  import Puzzle from 'lucide/dist/esm/icons/puzzle.mjs'
  import { Switch } from '../../ui-controls/src/api'
  import { dur, slide } from '../../platform/src/api'
  import { workspace } from '../../workspace/src/api'
  import ExtensionGaps from './ExtensionGaps.svelte'
  import ExtensionLink from './ExtensionLink.svelte'
  import { extensions, NOT_WORKING } from './extensions.svelte'

  let opened = $state<string | null>(null)
  onMount(() => void extensions.start())
  async function options(id: string) {
    const page = await extensions.optionsOf(id)
    if (!page) return
    workspace.openPage(page, 'front')
  }
</script>

{#each extensions.list as one (one.id)}
  <div class="orden-setting extension">
    <button
      class="orden-press name"
      aria-expanded={opened === one.id}
      onclick={() => (opened = opened === one.id ? null : one.id)}
    >
      {#if one.picture}
        <img src={one.picture} alt="" draggable="false" />
      {:else}
        <Glyph icon={Puzzle} />
      {/if}
      <span class="what">
        <span class="named orden-one-line">{one.name}</span>
        {#if one.cannotRun !== null}
          <small class="warn">{NOT_WORKING}</small>
        {:else if one.problem}
          <small class="warn">Did not load</small>
        {:else}
          <small>{one.version}</small>
        {/if}
      </span>
    </button>
    {#if one.cannotRun === null}
      <Switch
        on={one.enabled}
        label="Turn {one.name} on or off"
        onchange={(on: boolean) => void extensions.enable(one.id, on)}
      />
    {:else}
      <button class="orden-chip is-danger" onclick={() => void extensions.remove(one.id)}>Remove</button>
    {/if}
  </div>
  {#if one.cannotRun !== null}
    <p class="warn cannot">{one.cannotRun}</p>
  {/if}
  {#if opened === one.id}
    <div class="details" transition:slide={{ duration: dur(140) }}>
      {#if one.problem}
        <p class="warn">{one.problem}</p>
      {/if}
      {#if one.gaps}
        <ExtensionGaps gaps={one.gaps} />
      {/if}
      {#if one.permissions.length}
        <ul class="asks orden-plain-list" aria-label="Permissions">
          {#each one.permissions as ask (ask)}
            <li>{ask}</li>
          {/each}
        </ul>
      {/if}
      <div class="rows">
        {#if one.options}
          <button class="orden-chip" onclick={() => void options(one.id)}> Options </button>
        {/if}
        <button class="orden-chip is-danger" onclick={() => void extensions.remove(one.id)}> Remove </button>
      </div>
    </div>
  {/if}
{/each}

<ExtensionLink look="orden-setting" />
{#if extensions.failed}
  <p class="warn">{extensions.failed}</p>
{:else if extensions.asking}
  <ExtensionGaps gaps={extensions.asking.gaps} asking />
{/if}

<style>
  .extension .name {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0;
    border: none;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .extension img,
  .extension :global(svg) {
    flex: none;
    width: var(--icon-lg);
    height: var(--icon-lg);
    object-fit: contain;
    stroke-width: 1.5;
    color: var(--muted);
  }
  .what {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  small {
    color: var(--muted-strong);
    font-size: var(--text-xs);
  }
  .warn {
    color: var(--danger-word);
  }
  .details {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: 0 0 var(--space-2) calc(var(--icon-lg) + var(--space-2));
  }
  .details p {
    margin: 0;
    font-size: var(--text-xs);
  }
  .asks {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    color: var(--muted-strong);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
  }
  .asks li {
    padding: 1px var(--space-1);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
  }
  .rows {
    display: flex;
    gap: var(--space-2);
  }
  .cannot {
    padding: 0 0 var(--space-2) calc(var(--icon-lg) + var(--space-2));
  }
  p.warn {
    margin: 0;
    font-size: var(--text-xs);
  }
</style>
