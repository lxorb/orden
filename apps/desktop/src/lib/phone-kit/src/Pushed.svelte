<script lang="ts">
  import type { Snippet } from 'svelte'
  import { giveWayBack } from './way-back'

  const { onback, children }: { onback: () => void; children: Snippet } = $props()
  giveWayBack(() => onback())
</script>

{@render children()}
