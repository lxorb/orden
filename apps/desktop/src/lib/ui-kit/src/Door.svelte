<script lang="ts" generics="T">
  import { type Snippet, untrack } from 'svelte'
  import { atOnce, holdKeyboard } from './doors.svelte'
  import { reloading } from './reloading.svelte'

  const {
    open,
    load,
    loud = false,
    children,
  }: {
    open: boolean
    load: () => Promise<T>
    loud?: boolean
    children: Snippet<[T]>
  } = $props()
  let got = $state.raw<{ one: T } | null>(null)
  let asking = false
  function lost() {
    asking = false
    if (loud && open) reloading.loose = true
  }
  $effect(() => {
    if (!open || asking) return
    asking = true
    const land = loud ? untrack(holdKeyboard) : atOnce
    void load().then(
      (one) => land(() => (got = { one })),
      () => land(lost),
    )
  })
</script>

{#if got && open}
  {@render children(got.one)}
{/if}
