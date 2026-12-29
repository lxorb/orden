<script lang="ts">
  import type { Snippet } from 'svelte'

  type Shape = { label: string; tight?: boolean } | { label?: never; tight?: never }
  type Props = Shape & { checked: boolean; onpick: () => void; children: Snippet }
  const { label, checked, tight = false, onpick, children }: Props = $props()
</script>

{#snippet ring()}<span class="ring" aria-hidden="true"></span>{/snippet}

<button
  class="orden-press orden-raise card"
  class:tight
  class:tile={!label}
  type="button"
  role="radio"
  aria-checked={checked}
  onclick={onpick}
>
  {#if label}
    {@render children()}
    <span class="label">{@render ring()}{label}</span>
  {:else}
    {@render ring()}
    {@render children()}
  {/if}
</button>

<style>
  .card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-3) var(--space-3);
    border-radius: var(--radius-lg);
    border: 1.5px solid transparent;
    cursor: pointer;
    background: var(--card);
    box-shadow:
      var(--shadow-sm),
      0 8px 24px rgb(16 24 40 / 0.08);
    color: var(--text);
    font-family: inherit;
    font-size: 14px;
    font-weight: 500;
    line-height: inherit;
  }
  .card,
  .tile .ring {
    transition: 0.25s var(--ease-out);
  }
  .card {
    transition-property: border-color, transform;
  }
  .card[aria-checked='true'] {
    border-color: var(--accent);
  }
  .tile {
    position: relative;
    height: 104px;
    padding: 0 var(--space-2);
    min-width: 0;
  }
  .ring {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    border: 1.5px solid var(--line-strong);
    display: grid;
    place-items: center;
  }
  .tile .ring {
    position: absolute;
    top: 8px;
    right: 8px;
    width: 16px;
    height: 16px;
  }
  [aria-checked='true'] .ring {
    background: var(--accent);
    border-color: var(--accent);
  }
  [aria-checked='true'] .ring::after {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #fff;
  }
  .label {
    display: flex;
    align-items: center;
    gap: var(--space-and-half);
  }
  @media (max-width: 640px) {
    .tight {
      padding: var(--space-3) var(--space-2);
    }
  }
</style>
