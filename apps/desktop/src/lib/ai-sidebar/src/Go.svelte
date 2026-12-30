<script lang="ts">
  import { keepFocus } from '../../ui-kit/src/api'
  import Mark from './Mark.svelte'
  import { SEND } from './paths'

  interface Props {
    label: string
    stops: boolean
    disabled: boolean
    onstop: () => void
    onsend: () => void
  }
  const { label, stops, disabled, onstop, onsend }: Props = $props()
</script>

{#if stops}
  <button class="orden-press is-sprung is-inverse go" title="Stop" aria-label="Stop" onclick={onstop}>
    <svg viewBox="0 0 13 13" aria-hidden="true"><rect x="2.5" y="2.5" width="8" height="8" rx="1.4" /></svg>
  </button>
{:else}
  <button
    class="orden-press is-sprung is-inverse go"
    title={label}
    aria-label={label}
    {disabled}
    onpointerdown={keepFocus}
    onmousedown={keepFocus}
    onclick={onsend}
  >
    <Mark path={SEND} size="var(--mark)" />
  </button>
{/if}

<style>
  .go {
    --mark: 14px;
    --size: var(--row-height-sm);
    --inset: calc((var(--go-line, var(--size)) - var(--size)) / 2);
    flex: none;
    display: grid;
    place-items: center;
    width: var(--size);
    height: var(--size);
    margin-block: 0 var(--inset);
    margin-inline: calc(var(--space-1) / 2) var(--inset);
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--text-strong);
    color: var(--bg);
  }
  :global([data-touch]) .go {
    --mark: var(--touch-mark);
  }
  .go:disabled {
    background: var(--surface-hover);
    color: var(--muted);
  }
  svg {
    width: var(--mark);
    height: var(--mark);
    fill: currentColor;
  }
</style>
