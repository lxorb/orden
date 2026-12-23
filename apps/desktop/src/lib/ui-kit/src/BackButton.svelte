<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { HTMLButtonAttributes } from 'svelte/elements'
  import BackLayer from './BackLayer.svelte'

  type Rest = Omit<HTMLButtonAttributes, 'aria-label' | 'class' | 'onclick' | 'type'>
  const {
    onback,
    held = false,
    children,
    ...rest
  }: { onback: () => unknown; held?: boolean; children?: Snippet } & Rest = $props()
</script>

<BackLayer open={!held} {onback} />
<button {...rest} type="button" class="orden-glyph back" aria-label="Back" onclick={() => void onback()}>
  {#if children}{@render children()}{:else}<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg
    >{/if}
</button>
