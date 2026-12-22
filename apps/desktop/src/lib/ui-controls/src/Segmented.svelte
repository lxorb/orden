<script lang="ts" generics="Value">
  import { segmented } from '../../ui-kit/src/api'

  const {
    label,
    options,
    value,
    onpick,
  }: {
    label: string
    options: { label: string; value: Value }[]
    value: Value
    onpick: (value: Value) => void
  } = $props()
</script>

<div class="orden-segmented" role="radiogroup" aria-label={label} use:segmented>
  {#each options as one (one.label)}
    <button
      type="button"
      role="radio"
      class:on={value === one.value}
      aria-checked={value === one.value}
      onclick={() => onpick(one.value)}
    >
      {one.label}
    </button>
  {/each}
</div>
