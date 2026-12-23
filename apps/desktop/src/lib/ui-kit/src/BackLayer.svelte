<script lang="ts">
  import type { Snippet } from 'svelte'
  import { closeOnBack, layer } from './backstack.svelte'
  import { giveWayBack } from './way-back'

  const {
    open = true,
    onback,
    under = false,
    escape = false,
    children,
  }: { open?: boolean; onback: () => unknown; under?: boolean; escape?: boolean; children?: Snippet } = $props()
  const back = () => onback()
  giveWayBack(back)
  $effect.pre(() => (escape ? layer(open, back) : closeOnBack(open, back, under)))
</script>

{@render children?.()}
