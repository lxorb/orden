<script lang="ts">
  const { added, removed }: { added: number; removed: number } = $props()
</script>

<span class="orden-row-meta tally">
  {#if added || !removed}<ins>+{added}</ins>{/if}
  {#if removed}<del>−{removed}</del>{/if}
</span>

<style>
  .tally {
    display: inline-flex;
    gap: var(--space-1);
  }
  ins,
  del {
    text-decoration: none;
  }
  ins {
    color: var(--success-word);
  }
  del {
    color: var(--danger-word);
  }
</style>
