<script lang="ts">
  import { Select } from '../../ui-controls/src/api'

  const {
    label,
    value,
    options,
    onchange,
  }: {
    label: string
    value: string
    options: { value: string; label: string }[]
    onchange: (value: string) => void
  } = $props()
</script>

<div class="orden-setting pass-row">
  <span class="name">{label}</span>
  <Select {label} {value} {options} {onchange} />
</div>
