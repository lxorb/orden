<script lang="ts">
  import type { Component } from 'svelte'
  import { type Latched, overlays } from '../../src/lib/ui-kit/src/api'

  const { sheet }: { sheet: Latched<Component> } = $props()
</script>

<svelte:window onkeydown={(event: KeyboardEvent) => event.key === 'Escape' && overlays.escape(event)} />

<textarea>Words</textarea>
{#if sheet.asked}
  {#await sheet.asked then Sheet}<Sheet />{/await}
{/if}
