<script lang="ts">
  import { progress } from '../../sync-store/src/late'
  import { toastDoor, viewport } from '../../ui-kit/src/api'

  const { shown } = $derived(progress)
  const Toast = $derived(toastDoor.one)
  const count = (many: number) => many.toLocaleString('en')
  const words = $derived.by(() => {
    if (shown?.offline) return 'Offline'
    return shown?.most ? `Syncing ${count(shown.done)} of ${count(shown.most)}` : 'Syncing'
  })
  $effect(() => (progress.on ? progress.follow() : undefined))
  $effect(() => {
    if (shown) void toastDoor.ask()
  })
</script>

{#if shown && Toast && !viewport.softKeys}
  <Toast
    {words}
    said={() => (shown.offline ? 'Offline' : 'Syncing')}
    share={shown.most ? shown.done / shown.most : null}
    actions={[{ label: 'Dismiss', look: 'quiet', run: () => progress.putAway() }]}
    ongone={() => progress.putAway()}
    data-sync-progress
  />
{/if}
