<script lang="ts">
  import type { ComponentProps } from 'svelte'
  import Setting from './Setting.svelte'
  import Switch from './Switch.svelte'

  const {
    label,
    on,
    onchange,
    disabled = false,
    ...rest
  }: Omit<ComponentProps<typeof Setting>, 'label' | 'as' | 'onpress' | 'children' | 'onchange'> & {
    label: string
    on: boolean
    onchange: (on: boolean) => void
    disabled?: boolean
  } = $props()
</script>

<Setting {...rest} {label} onpress={disabled ? undefined : () => onchange(!on)}>
  <Switch {on} {label} {disabled} {onchange} />
</Setting>
