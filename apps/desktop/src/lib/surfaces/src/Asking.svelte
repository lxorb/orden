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
    class="orden-screen sheet asking"
    use:trap
    role="dialog"
    aria-modal="true"
    aria-label={label}
    transition:scale={{ duration: LAYER.rise, start: LAYER.start, easing: cubicOut }}
  >
    {@render children()}
  </div>
{/if}

<style>
  .asking {
    --screen-width: var(--screen-ask);
    z-index: var(--z-sheet);
    padding: var(--space-5);
  }
  :global(.asking form) {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
  }
  :global(.asking :where(.title)) {
    margin: 0;
    font-size: var(--text-base);
    font-weight: var(--weight-strong);
    color: var(--text-strong);
  }
  :global(.asking :where(.detail)) {
    margin: 0;
    font-size: var(--text-sm);
    line-height: 1.5;
    color: var(--muted-strong);
  }
  :global(.asking :where(input:not([type='checkbox']), textarea)) {
    width: 100%;
    padding: 10px 12px;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--bg);
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-base);
    transition:
      border-color var(--dur-fast) var(--ease-out),
      box-shadow var(--dur-fast) var(--ease-out);
  }
  :global(.asking :where(.row)) {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2);
  }
  :global([data-touch]) .asking {
    padding-bottom: var(--touch-bottom);
  }
  :global([data-touch] .asking :where(.title, input:not([type='checkbox']), textarea)) {
    font-size: var(--touch-text);
  }
</style>
