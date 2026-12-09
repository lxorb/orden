<script lang="ts">
  import { chat } from './chat-parts'
  import Spawned from './Spawned.svelte'
  import Waiting from './review/Waiting.svelte'

  const { id }: { id: string } = $props()
  $effect(() => chat.peek(id))
  const parts = $derived(
    (chat.watched[id] ?? []).flatMap((turn) =>
      turn.parts.flatMap((part) => (part.kind === 'tool' && part.state === 'asking' ? [part] : [])),
    ),
  )
</script>

<Spawned threads={[id]} />
{#each parts as part (part.id)}
  <Waiting {part} thread={chat.threadOf(id)} keyed={false} />
{/each}
