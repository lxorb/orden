<script lang="ts">
  import { DateAsk } from '../../src/lib/ui-controls/src/api'

  const { asked }: { asked: { open: boolean } } = $props()
</script>

{#if asked.open}
  <DateAsk kind="date" value="" at={new DOMRect()} onpick={() => (asked.open = false)} />
{/if}
