<script lang="ts">
  const { d }: { d: string } = $props()
</script>

<svg class="mark" viewBox="0 0 24 24" aria-hidden="true"><path {d} /></svg>

<style>
  .mark {
    width: var(--icon-md);
    height: var(--icon-md);
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
