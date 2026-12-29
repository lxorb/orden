<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements'
  import { SEARCH_MARK } from '../../ui-kit/src/api'
  import { writeField } from './write-field'

  type Pressed = KeyboardEvent & { currentTarget: HTMLInputElement }
  interface Props extends Omit<HTMLInputAttributes, 'class' | 'value' | 'oninput' | 'onkeydown'> {
    value: string
    onvalue: (value: string) => void
    onkeydown?: (event: Pressed) => void
  }
  const { value, onvalue, onkeydown, ...rest }: Props = $props()
  function pressed(event: Pressed) {
    if (event.key !== 'Escape' || !value) {
      onkeydown?.(event)
      return
    }
    event.preventDefault()
    event.stopPropagation()
    writeField(event.currentTarget, '')
  }
</script>

<label class="orden-field search">
  <svg class="orden-field-mark" viewBox="0 0 13 13" aria-hidden="true"><path d={SEARCH_MARK} /></svg>
  <input
    type="search"
    spellcheck="false"
    autocapitalize="off"
    autocomplete="off"
    {...rest}
    {value}
    oninput={(event) => onvalue(event.currentTarget.value)}
    onkeydown={pressed}
  />
</label>

<style>
  input::-webkit-search-cancel-button {
    display: none;
  }
</style>
