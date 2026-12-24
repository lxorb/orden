<script lang="ts">
  import type { Snippet } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { dur, slide } from '../../platform/src/api'

  const { label, open, onpress, children }: { label: string; open: boolean; onpress: () => void; children: Snippet } =
    $props()
</script>

<button class="fold" aria-expanded={open} onclick={onpress}>
  <svg class:open viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" /></svg>
  {label}
</button>
{#if open}
  <div class="folded" transition:slide={{ duration: dur(180), easing: cubicOut }}>{@render children()}</div>
{/if}

<style>
  .fold {
    display: inline-flex;
    align-items: center;
    gap: calc(var(--space-1) + 1px);
    align-self: flex-start;
    padding: 0;
    border: none;
    background: none;
    color: var(--muted-strong);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    cursor: default;
    transition: color var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .fold:hover {
      color: var(--text-strong);
    }
  }
  .fold:focus-visible {
    outline-offset: 2px;
    border-radius: var(--radius-sm);
  }
  svg {
    flex: none;
    width: 14px;
    height: 14px;
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
    transition: transform var(--dur-fast) var(--ease-out);
  }
  svg.open {
    transform: rotate(90deg);
  }
  .folded {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-inline-start: calc(var(--space-4) + 1px);
  }
</style>
