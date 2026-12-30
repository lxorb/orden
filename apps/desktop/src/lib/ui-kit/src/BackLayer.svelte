<script lang="ts">
  import type { Unlocked } from '@orden/contracts'
  import type { Snippet } from 'svelte'
  import { closeOnBack, layer, stepBack } from './backstack.svelte'
  import { giveWayBack } from './way-back'

  const {
    open = true,
    onback,
    under = false,
    escape,
    children,
  }: { open?: boolean; onback: () => unknown; under?: boolean; escape?: Unlocked; children?: Snippet } = $props()
  const back = () => onback()
  giveWayBack(() => (under && open ? stepBack() : back()))
  $effect.pre(() => (escape ? layer(escape, open, back) : closeOnBack(open, back, under)))
</script>

{@render children?.()}
