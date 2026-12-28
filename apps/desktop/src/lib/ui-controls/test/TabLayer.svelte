<script lang="ts">
  import { layer } from '../../ui-kit/src/api'
  import { tabLayers } from './tab-layers.svelte'

  const { name }: { name: string } = $props()
  const open = $derived(tabLayers.open.includes(name))
  $effect(() => layer('app', open, () => tabLayers.shut(name)))
</script>
