<script lang="ts">
  import { providePort } from '@orden/contracts'
  import { toastDoor } from '../../ui-kit/src/api'
  import { UNDO_WORDS, undoToast } from './undo-toast.svelte'

  const Toast = $derived(toastDoor.one)
  void toastDoor.ask()
  $effect(() => providePort('shell.notice', { say: (words) => undoToast.say(words) }))
  const said = $derived(undoToast.own?.said ?? null)
  function undo() {
    const own = undoToast.own
    undoToast.dismiss()
    void own?.undo()
  }
</script>

<div class="own">
  {#if undoToast.notice && Toast}
    <Toast words={undoToast.notice} ongone={() => undoToast.dismiss()} data-own-notice />
  {:else if said && Toast}
    <Toast
      words={UNDO_WORDS[said]}
      said={() => `${UNDO_WORDS[said]}. Undo`}
      actions={[{ label: 'Undo', run: undo }]}
      ongone={() => undoToast.dismiss()}
      data-own-undo
      onpointerenter={() => undoToast.hold()}
      onpointerleave={() => undoToast.linger()}
    />
  {/if}
</div>

<style>
  .own {
    position: fixed;
    inset-inline: 0;
    bottom: calc(max(var(--inset-bottom, 0px) + var(--touch-row), var(--tools-bottom, 0px)) + var(--space-3));
    z-index: var(--z-sheet);
    display: grid;
    grid-template-columns: minmax(0, 28rem);
    justify-content: center;
    padding-inline: max(var(--space-4), var(--inset-left)) max(var(--space-4), var(--inset-right));
    pointer-events: none;
  }
  :global(body:has([data-phone-add])) .own {
    bottom: calc(var(--inset-bottom, 0px) + 2 * var(--touch-row) + var(--space-4) + var(--space-3));
  }
  .own > :global(*) {
    pointer-events: auto;
  }
</style>
