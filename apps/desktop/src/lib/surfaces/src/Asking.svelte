<script lang="ts">
  import type { Source } from '@orden/contracts'
  import type { Snippet } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import type { HTMLAttributes } from 'svelte/elements'
  import { fade, LAYER, scale } from '../../platform/src/api'
  import { trap } from '../../ui-controls/src/api'
  import { layer } from '../../ui-kit/src/api'

  const {
    source,
    open,
    label,
    onclose,
    children,
    ...rest
  }: {
    source: Source
    open: boolean
    label: string
    onclose: () => void
    children: Snippet
  } & HTMLAttributes<HTMLDivElement> = $props()
  let scrim = $state<HTMLElement>()
  let sheet = $state<HTMLElement>()
  $effect(() => layer({ source, drawn: () => [scrim, sheet] }, open, () => onclose()))
</script>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div bind:this={scrim} class="orden-scrim" transition:fade={{ duration: LAYER.fade }} onclick={onclose}></div>

  <div
    {...rest}
    bind:this={sheet}
    class="orden-screen sheet orden-asking"
    use:trap
    role="dialog"
    aria-modal="true"
    aria-label={label}
    transition:scale={{ duration: LAYER.rise, start: LAYER.start, easing: cubicOut }}
  >
    {@render children()}
  </div>
{/if}
