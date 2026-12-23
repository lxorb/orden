<script lang="ts">
  import type { Snippet } from 'svelte'
  import { closeOnBack } from '../../ui-kit/src/api'

  const { onback, title = '', children }: { onback: () => void; title?: string; children?: Snippet } = $props()
  $effect(() => closeOnBack(true, () => onback()))
</script>

<header>
  <button class="orden-glyph back" aria-label="Back" title="Back" onclick={onback}>
    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg>
  </button>
  {#if title}<span>{title}</span>{/if}
  {@render children?.()}
</header>

<style>
  header {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .back {
    margin-inline-start: -6px;
  }
  span {
    flex: 1;
    min-width: 0;
    padding: 3px 0;
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
    overflow-wrap: anywhere;
  }
</style>
