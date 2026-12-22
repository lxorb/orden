<script lang="ts">
  const { why }: { why: string } = $props()
</script>

<p class="orden-layer" role="alert">{why}</p>

<style>
  p {
    position: absolute;
    inset: calc(100% + var(--space-1)) 0 auto;
    z-index: var(--z-popover);
    margin: 0;
    padding: var(--space-2) var(--row-pad);
    color: var(--danger);
    font-size: var(--text-sm);
  }
  p::first-letter {
    text-transform: uppercase;
  }
</style>
