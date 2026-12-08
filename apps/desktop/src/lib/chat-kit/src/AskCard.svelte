<script lang="ts">
  import type { Snippet } from 'svelte'

  const { children, answers }: { children: Snippet; answers: Snippet } = $props()
</script>

<div class="asking">
  {@render children()}
  <div class="answers">{@render answers()}</div>
</div>

<style>
  .asking {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-2);
    border: 1px solid var(--accent-line);
    border-radius: var(--radius-md);
    background: var(--surface);
  }
  .asking > :global(p) {
    margin: 0;
    color: var(--text);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
  }
  .answers {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    container: answers / inline-size;
  }
  @container answers (width < 24rem) {
    .answers :global(.orden-keys) {
      display: none;
    }
  }
</style>
