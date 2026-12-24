<script lang="ts">
  import { Select } from '../../ui-controls/src/api'

  const {
    label,
    value,
    options,
    width,
    indented = false,
    onchange,
  }: {
    label: string
    value: string
    options: { value: string; label: string }[]
    width: string
    indented?: boolean
    onchange: (value: string) => void
  } = $props()
</script>

<div class="pick orden-edit-row" class:is-indented={indented} style:--pick={width}>
  <span class="pass-label">{label}</span>
  <Select plain {label} {value} {options} {onchange} />
</div>

<style>
  .pick {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
  }
  .pass-label {
    flex: 1;
  }
  .is-indented .pass-label {
    padding-inline-start: calc(var(--icon-md) + var(--space-2));
  }
  .pick > :global(:last-child) {
    flex: none;
    width: var(--pick);
  }
</style>
