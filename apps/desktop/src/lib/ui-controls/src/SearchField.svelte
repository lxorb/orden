<script lang="ts">
  import type { HTMLInputAttributes } from 'svelte/elements'
  import { SEARCH_MARK } from '../../ui-kit/src/api'

  interface Props extends Omit<HTMLInputAttributes, 'class' | 'value' | 'oninput'> {
    value: string
    onvalue: (value: string) => void
  }
  const { value, onvalue, ...rest }: Props = $props()
</script>

<label class="orden-field search">
  <svg class="orden-field-mark" viewBox="0 0 13 13"><path d={SEARCH_MARK} /></svg>
  <input
    spellcheck="false"
    autocapitalize="off"
    {...rest}
    {value}
    oninput={(event) => onvalue(event.currentTarget.value)}
  />
</label>
