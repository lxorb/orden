<script lang="ts">
  import { dictating, type Dictates } from '../src/api'

  const { draft }: { draft: { text: string } } = $props()
  let field = $state<HTMLTextAreaElement>()
  const owner: Dictates = { field: () => field }
</script>

<textarea aria-label="Draft" bind:this={field} bind:value={draft.text} use:dictating={owner}></textarea>
