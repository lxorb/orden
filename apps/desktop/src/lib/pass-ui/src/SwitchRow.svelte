<script lang="ts">
  const { label, on, onchange }: { label: string; on: boolean; onchange: (on: boolean) => void } = $props()
</script>

<button class="orden-setting pass-row" type="button" role="switch" aria-checked={on} onclick={() => onchange(!on)}>
  <span class="name">{label}</span>
  <span class="orden-switch" class:on aria-hidden="true"></span>
</button>
