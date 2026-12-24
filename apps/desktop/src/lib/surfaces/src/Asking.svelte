<script lang="ts">
  import type { Snippet } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import type { HTMLAttributes } from 'svelte/elements'
  import { fade, LAYER, scale } from '../../platform/src/api'
  import { trap } from '../../ui-controls/src/api'
  import { layer } from '../../ui-kit/src/api'

  const {
    open,
    label,
    onclose,
    children,
    ...rest
  }: { open: boolean; label: string; onclose: () => void; children: Snippet } & HTMLAttributes<HTMLDivElement> =
    $props()
  $effect(() => layer(open, () => onclose()))
</script>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="orden-scrim" transition:fade={{ duration: LAYER.fade }} onclick={onclose}></div>

  <div
    {...rest}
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
