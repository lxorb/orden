<script lang="ts">
  const { path, size = '11px', weight = 1.4 }: { path: string; size?: string; weight?: number } = $props()
</script>

<svg viewBox="0 0 13 13" aria-hidden="true" style:width={size} style:height={size} style:stroke-width={weight}
  ><path d={path} /></svg
>

<style>
  svg {
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
