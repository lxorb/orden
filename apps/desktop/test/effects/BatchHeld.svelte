<script lang="ts">
  let held = $state.raw<{ name: string } | null>(null)
  let asked = $state.raw(Promise.resolve(''))
  let open = $state(true)
  let heard = $state.raw('')
  $effect(() => {
    heard = held?.name ?? 'none'
  })
  export function put(next: { name: string } | null, answer = Promise.resolve('')) {
    held = next
    asked = answer
  }
  export function show(next: boolean) {
    open = next
  }
</script>

{#if open}
  {#await asked}<i>{held?.name} {heard}</i>{:then answer}<b>{held?.name} {heard} {answer}</b>{/await}
{/if}
