<script lang="ts">
  const { label, drawn = 'M8 3.5v9M3.5 8h9', onadd }: { label: string; drawn?: string; onadd: () => void } = $props()
</script>

<button type="button" class="orden-setting" onclick={onadd}>
  <span class="orden-setting-mark" aria-hidden="true"
    ><svg class="orden-stroked" viewBox="0 0 16 16"><path d={drawn} /></svg></span
  >
  <span class="name">{label}</span>
</button>

<style>
  svg {
    width: 14px;
    height: 14px;
    stroke-width: 1.6;
  }
</style>
