<script lang="ts">
  import { type Component } from 'svelte'
  import { Door, quietly, reloading, Unloaded } from '../../src/lib/ui-kit/src/api'

  const { part, mark, menu }: Record<'part' | 'mark' | 'menu', () => Promise<Component>> = $props()
</script>

<div data-part>{#await part() then Part}<Part />{:catch}<Unloaded />{/await}</div>
<div data-mark>{#await quietly(mark()) then Mark}<Mark />{/await}</div>
<Door open load={menu} loud>
  {#snippet children(Menu)}<div data-menu><Menu /></div>{/snippet}
</Door>
{#if reloading.shown}<div data-corner><Unloaded card /></div>{/if}
