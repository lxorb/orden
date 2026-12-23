<script lang="ts">
  import { closeOnBack } from './backstack.svelte'

  const { open = true, onback, under = false }: { open?: boolean; onback: () => unknown; under?: boolean } = $props()
  let backs = $state(0)
  async function back() {
    const going = onback()
    if (going instanceof Promise) await going
    backs += 1
  }
  $effect.pre(() => {
    void backs
    return closeOnBack(open, () => void back(), under)
  })
</script>
