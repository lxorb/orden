<script lang="ts">
  import { asksIn, chat } from './chat-parts'
  import Spawned from './Spawned.svelte'
  import Waiting from './review/Waiting.svelte'

  const { id }: { id: string } = $props()
  $effect(() => chat.peek(id))
</script>

<Spawned threads={[id]} />
{#each asksIn(id, chat.watched[id]?.turns ?? []) as { ask, part } (ask.id)}
  <Waiting {ask} {part} />
{/each}
