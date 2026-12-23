<script lang="ts">
  import type { HTMLAttributes } from 'svelte/elements'

  const { children, ...rest }: HTMLAttributes<HTMLDivElement> = $props()
</script>

<div class="app" {...rest}>{@render children?.()}</div>

<style>
  .app {
    position: fixed;
    inset: 0 0 var(--keyboard);
    display: flex;
    flex-direction: column;
    padding: var(--inset-top) var(--inset-right) var(--inset-bottom) var(--inset-left);
    background: var(--bg);
    color: var(--text);
    font-family: var(--font-ui);
    -webkit-font-smoothing: antialiased;
  }
</style>
