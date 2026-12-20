<script lang="ts">
  import type { Snippet } from 'svelte'

  const { children }: { children: Snippet } = $props()
</script>

<ul class="card">{@render children()}</ul>

<style>
  .card {
    --radius-row: 0px;
    flex: none;
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    border-radius: var(--card-radius);
    background: var(--surface);
    overflow: hidden;
  }
  .card > :global(:not(:first-child)) {
    box-shadow: inset 0 1px var(--line);
  }
</style>
