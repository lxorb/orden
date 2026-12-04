<script lang="ts">
  import { closeOnBack } from '../../ui-kit/src/api'
  import PushStack from '../src/PushStack.svelte'

  const { closed }: { closed: (which: string) => void } = $props()
  let outer = $state(true)
  let inner = $state(true)
  function shut(which: 'outer' | 'inner') {
    if (which === 'outer') outer = false
    else inner = false
    closed(which)
  }
  $effect(() => closeOnBack(outer, () => shut('outer')))
  $effect(() => closeOnBack(inner, () => shut('inner')))
</script>

<PushStack shown={outer ? true : null} onback={() => shut('outer')} name="outer">
  {#snippet under()}root{/snippet}
  {#snippet over()}
    <PushStack shown={inner ? true : null} onback={() => shut('inner')} name="inner">
      {#snippet under()}<p data-first>first</p>{/snippet}
      {#snippet over()}<p data-second>second</p>
        <p data-own>row</p>{/snippet}
    </PushStack>
  {/snippet}
</PushStack>
