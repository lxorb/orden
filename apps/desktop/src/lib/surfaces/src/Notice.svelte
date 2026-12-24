<script lang="ts">
  import { toastDoor } from '../../ui-kit/src/api'

  const {
    showing,
    words,
    label,
    run,
    ongone,
  }: { showing: boolean; words: string; label: string; run: () => void; ongone: () => void } = $props()
  const Toast = $derived(toastDoor.one)
  void toastDoor.ask()
</script>

{#if showing && Toast}
  <Toast
    {words}
    stacked
    at="center"
    actions={[
      { label: 'Dismiss', look: 'quieter', run: ongone },
      { label, look: 'link', run },
    ]}
    {ongone}
  />
{/if}
