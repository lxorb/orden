<script lang="ts">
  import type { Snippet } from 'svelte'
  import { giveTabShown } from '../../platform/src/api'
  import { portal } from './portal'

  const { children }: { children: Snippet } = $props()
  giveTabShown(() => true)
</script>

<div use:portal>{@render children()}</div>
