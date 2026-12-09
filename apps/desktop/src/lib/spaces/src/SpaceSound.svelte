<script lang="ts">
  import { quietly } from '../../ui-kit/src/api'
  import SoundMark from './SoundMark.svelte'
  import { spaceSets } from '../../workspace/src/api'

  const { id }: { id: string } = $props()
</script>

{#await quietly(spaceSets()) then { sets }}
  {#if sets.playing.includes(id)}<SoundMark />{/if}
{/await}
