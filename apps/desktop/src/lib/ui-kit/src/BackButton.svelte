<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { HTMLButtonAttributes } from 'svelte/elements'
  import BackLayer from './BackLayer.svelte'
  import { wayBack } from './way-back'

  type Rest = Omit<HTMLButtonAttributes, 'aria-label' | 'class' | 'onclick' | 'type'>
  const { onback, children, ...rest }: { onback?: () => unknown; children?: Snippet } & Rest = $props()
  const way = wayBack()
  const back = $derived(onback ?? way)
</script>

{#if onback}<BackLayer {onback} />{/if}
{#if back}
  <button {...rest} type="button" class="orden-glyph back" aria-label="Back" onclick={() => void back()}>
    {#if children}{@render children()}{:else}<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg
      >{/if}
  </button>
{/if}
