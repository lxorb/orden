<script lang="ts">
  import PhoneHeader from '../src/PhoneHeader.svelte'
  import PushStack from '../src/PushStack.svelte'

  const { closed }: { closed: (which: string) => void } = $props()
  const open = $state({ below: 2, outer: 1, inner: 1 })
  function shut(which: keyof typeof open) {
    open[which] -= 1
    closed(which)
  }
</script>

<PushStack shown={open.outer || null} onback={() => shut('outer')} name="outer">
  {#snippet under()}
    <PushStack shown={open.below || null} onback={() => shut('below')} name="below">
      {#snippet under()}<PhoneHeader title="Root" />{/snippet}
      {#snippet over()}<PhoneHeader title="Below" />{/snippet}
    </PushStack>
  {/snippet}
  {#snippet over()}
    <PushStack shown={open.inner || null} onback={() => shut('inner')} name="inner">
      {#snippet under()}<PhoneHeader title="First" />
        <p data-first>first</p>{/snippet}
      {#snippet over()}<p data-second>second</p>
        <p data-own>row</p>{/snippet}
    </PushStack>
  {/snippet}
</PushStack>
