<script lang="ts">
  import type { Snippet } from 'svelte'

  const { bare = false, children }: { bare?: boolean; children: Snippet } = $props()
</script>

<div class="held" class:bare>{@render children()}</div>

<style>
  .held {
    position: relative;
    max-width: min(70%, 36rem);
    min-width: 0;
  }
  .bare {
    align-self: flex-end;
    max-width: min(85%, 100% - 2 * var(--row-height-sm));
  }
  .held > :global(.tools) {
    position: absolute;
    top: 50%;
    inset-inline-end: 100%;
    display: flex;
    padding-inline-end: var(--space-half);
    translate: 0 -50%;
    opacity: 0;
    transition: opacity var(--dur-fast) var(--ease-out);
  }
  :global(:is(.said, .queued):hover) > .held > :global(.tools),
  .held > :global(.tools:focus-within) {
    opacity: 1;
  }
  :global([data-touch]) .held {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
  }
  :global([data-touch]) .held > :global(.tools) {
    position: static;
    padding: 0;
    translate: none;
    opacity: 1;
  }
</style>
