<script lang="ts">
  import type { Snippet } from 'svelte'
  import { BackButton } from '../../ui-kit/src/api'

  const { onback, title = '', children }: { onback: () => void; title?: string; children?: Snippet } = $props()
</script>

<header>
  <BackButton {onback} title="Back" />
  {#if title}<span>{title}</span>{/if}
  {@render children?.()}
</header>

<style>
  header {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  header > :global(.back) {
    margin-inline-start: calc(var(--space-3) / -2);
  }
  span {
    flex: 1;
    min-width: 0;
    padding-block: calc(var(--space-3) / 4);
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-head);
    font-weight: var(--weight-strong);
    overflow-wrap: anywhere;
  }
</style>
