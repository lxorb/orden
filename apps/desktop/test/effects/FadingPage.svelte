<script lang="ts">
  import { fade } from '../../src/lib/platform/src/api'
  import { BackLayer } from '../../src/lib/ui-kit/src/api'

  const { asked, shut }: { asked: { open: boolean }; shut: (name: string) => void } = $props()
  function over() {
    shut('over')
    asked.open = false
  }
</script>

<BackLayer onback={() => shut('under')} />
{#if asked.open}
  <div data-page out:fade={{ duration: 130 }}><BackLayer onback={over} /></div>
{/if}
