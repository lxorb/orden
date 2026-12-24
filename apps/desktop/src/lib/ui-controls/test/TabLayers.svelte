<script lang="ts">
  import { giveTabShown } from '../../platform/src/api'
  import { Portal } from '../src/api'
  import TabLayer from './TabLayer.svelte'
  import { tabLayers } from './tab-layers.svelte'

  giveTabShown(() => tabLayers.shown)
</script>

<TabLayer name="list" />
<TabLayer name="bubble" />
<Portal><TabLayer name="sheet" /></Portal>
