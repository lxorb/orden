<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { HTMLAttributes } from 'svelte/elements'
  import Hint from './Hint.svelte'

  const {
    label,
    hint,
    note,
    mark,
    as = 'div',
    onpress,
    children,
    class: more,
    ...row
  }: Omit<HTMLAttributes<HTMLElement>, 'onclick'> & {
    label: string | Snippet
    hint?: string | undefined
    note?: string | undefined
    mark?: Snippet
    as?: 'div' | 'label'
    onpress?: (() => void) | undefined
  } = $props()
</script>

<svelte:element
  this={as}
  role={onpress && 'presentation'}
  {...row}
  class={['orden-setting', onpress && 'pressable', more]}
  onclick={onpress}
>
  {@render mark?.()}
  <span class="name">
    {#if typeof label === 'string'}
      <span class="orden-named"
        >{label}{#if hint}<Hint text={hint} />{/if}</span
      >
      {#if note}<small>{note}</small>{/if}
    {:else}
      {@render label()}
    {/if}
  </span>
  {@render children?.()}
</svelte:element>
