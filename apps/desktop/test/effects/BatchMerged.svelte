<script lang="ts">
  import { flushSync, untrack } from 'svelte'

  interface Held {
    name: string
    open: boolean
    next?: Held
  }
  let held = $state.raw<Held | null>(null)
  const asked = Promise.resolve('')
  $effect(() => {
    const next = held?.next
    if (next)
      untrack(() => {
        flushSync(() => {
          held = next
        })
      })
  })
  export function put(next: Held | null) {
    held = next
  }
</script>

{#if held?.open}
  {#await asked}<i>{held.name}</i>{:then}<b>{held.name}</b>{/await}
{/if}
