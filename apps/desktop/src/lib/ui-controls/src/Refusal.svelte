<script lang="ts">
  const { why }: { why: string } = $props()
</script>

<p class="orden-layer orden-wrong" role="alert">{why}</p>

<style>
  p {
    position: absolute;
    inset: calc(100% + var(--space-1)) 0 auto;
    z-index: var(--z-popover);
    padding: var(--space-2) var(--row-pad);
  }
  p::first-letter {
    text-transform: uppercase;
  }
</style>
