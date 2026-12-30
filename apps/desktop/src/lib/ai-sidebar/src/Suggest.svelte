<script lang="ts">
  import Slash from 'lucide/dist/esm/icons/slash.mjs'
  import { keepFocus } from '../../ui-kit/src/api'
  import { Glyph } from '../../ui-controls/src/api'
  import { fly } from '../../platform/src/api'
  import MentionMark from './MentionMark.svelte'
  import { rise } from './motion'
  import type { Row } from './chat-parts'

  interface Props {
    rows: Row[]
    active: number
    onpick: (index: number) => void
    onlight: (index: number) => void
  }
  const { rows, active, onpick, onlight }: Props = $props()
</script>

<div class="suggest orden-layer" role="listbox" tabindex="-1" transition:fly={rise(6, 130)}>
  {#each rows as row, index (row.key)}
    <button
      class="orden-press row"
      class:lit={index === active}
      class:dim={!!row.dim}
      role="option"
      aria-selected={index === active}
      title={row.dim}
      tabindex="-1"
      onpointerdown={keepFocus}
      onmousedown={keepFocus}
      onpointermove={() => onlight(index)}
      onclick={() => onpick(index)}
    >
      {#if row.mark === 'command'}<Glyph node={Slash} />{:else if row.mark}<MentionMark kind={row.mark} />{/if}
      <span class="label orden-one-line" dir="auto">{row.label}</span>
      {#if row.hint}<span class="hint orden-one-line">{row.hint}</span>{/if}
    </button>
  {:else}
    <p class="orden-quiet">Nothing matches</p>
  {/each}
</div>

<style>
  .suggest {
    position: absolute;
    inset-inline: 0;
    bottom: calc(100% + 4px);
    z-index: var(--z-popover);
    display: flex;
    flex-direction: column;
    max-height: 18rem;
    overflow-y: auto;
    padding: var(--space-1);
  }
  .row {
    --mark: 12px;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--row-height-sm);
    padding: 0 var(--space-2);
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text);
    font-size: var(--text-sm);
    text-align: start;
  }
  p {
    margin: 0;
    padding: var(--space-1) var(--space-2);
  }
  .row.lit {
    --veil: var(--surface-hover);
    color: var(--text-strong);
  }
  .row.dim {
    opacity: 0.5;
  }
  .label,
  .hint {
    min-width: 0;
  }
  .hint {
    flex: 1;
    color: var(--muted);
    text-align: end;
  }
</style>
