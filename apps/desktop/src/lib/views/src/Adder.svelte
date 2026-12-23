<script lang="ts">
  const { label, onclick }: { label: string; onclick: () => void } = $props()
</script>

<button type="button" class="orden-row is-short is-quiet" {onclick}><span class="orden-row-label">{label}</span></button
>
