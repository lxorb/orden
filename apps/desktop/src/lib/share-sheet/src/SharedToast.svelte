<script lang="ts">
  import { toastDoor } from '../../ui-kit/src/api'

  const { words, onopen, ongone }: { words: string; onopen?: (() => void) | undefined; ongone: () => void } = $props()
  const Toast = $derived(toastDoor.one)
  void toastDoor.ask()
  function opened() {
    ongone()
    onopen?.()
  }
</script>

<div class="told" role="status" data-covers data-share-told>
  {#if Toast}
    <Toast {words} actions={onopen ? [{ label: 'Open', run: opened }] : []} {ongone} />
  {/if}
</div>

<style>
  .told {
    position: fixed;
    inset-inline: max(var(--space-3), var(--inset-left, 0px)) max(var(--space-3), var(--inset-right, 0px));
    bottom: calc(max(var(--inset-bottom, 0px), var(--tools-bottom, 0px)) + var(--space-4));
    z-index: var(--z-notice);
    display: grid;
    grid-template-columns: 1fr;
    max-width: 28rem;
    margin: 0 auto;
    pointer-events: none;
  }
  .told > :global(*) {
    pointer-events: auto;
  }
</style>
