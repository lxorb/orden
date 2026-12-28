<script lang="ts">
  import { dressCopy } from '@orden/markdown/code'
  import { type Copy, copyOn } from './clipboard'

  interface Props {
    copy: Copy
    label?: string
    look?: keyof typeof LOOKS
    short?: boolean
    alone?: boolean
    disabled?: boolean
  }
  const { copy, label = 'Copy', look = 'glyph', short = false, alone = false, disabled = false }: Props = $props()
  const LOOKS = {
    glyph: 'orden-glyph',
    chip: 'orden-chip is-worded',
    button: 'orden-button is-quiet is-soft is-worded',
    primary: 'orden-button is-worded',
  }
  let button: HTMLButtonElement
  $effect(() => dressCopy(button, label))
  export const press = (): void => void copyOn(button, copy)
  function pressed(event: MouseEvent) {
    event.stopPropagation()
    press()
  }
</script>

<button
  bind:this={button}
  class={LOOKS[look]}
  class:short
  class:alone
  type="button"
  title={label}
  {disabled}
  onclick={pressed}
></button>

<style>
  .short {
    width: var(--row-height-sm);
    height: var(--row-height-sm);
  }
  .alone {
    align-self: flex-start;
  }
</style>
