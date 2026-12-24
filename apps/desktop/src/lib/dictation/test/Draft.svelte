<script lang="ts">
  import { dictating } from '../src/keys'
  import type { Dictates } from '../src/voice.svelte'

  const { draft }: { draft: { text: string } } = $props()
  let field = $state<HTMLTextAreaElement>()
  const owner: Dictates = { field: () => field }
</script>

<textarea aria-label="Draft" bind:this={field} bind:value={draft.text} use:dictating={owner}></textarea>
