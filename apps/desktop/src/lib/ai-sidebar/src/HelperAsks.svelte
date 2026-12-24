<script lang="ts">
  import { askingIn, chat } from './chat-parts'
  import Spawned from './Spawned.svelte'
  import Waiting from './review/Waiting.svelte'

  const { id }: { id: string } = $props()
  $effect(() => chat.peek(id))
  const parts = $derived(askingIn(chat.watched[id] ?? []))
</script>

<Spawned threads={[id]} />
{#each parts as part (part.id)}
  <Waiting {part} thread={chat.threadOf(id)} />
{/each}
