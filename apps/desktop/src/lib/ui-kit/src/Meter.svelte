<script lang="ts">
  const {
    label,
    share,
    role = 'progressbar',
    near = false,
    full = false,
  }: { label: string; share: number; role?: 'progressbar' | 'meter'; near?: boolean; full?: boolean } = $props()
  const percent = $derived(Math.min(100, share * 100))
</script>

<div
  class="orden-meter"
  class:is-near={near}
  class:is-full={full}
  {role}
  aria-label={label}
  aria-valuemin={0}
  aria-valuemax={100}
  aria-valuenow={Math.round(percent)}
>
  <div class="orden-meter-fill" style:width="{percent}%"></div>
</div>
