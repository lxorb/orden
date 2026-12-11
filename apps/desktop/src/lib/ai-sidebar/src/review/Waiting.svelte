<script lang="ts">
  import type { Part, Thread } from '../../../ai-providers/src/api'
  import Approval from './Approval.svelte'
  import Questions from './Questions.svelte'

  const {
    part,
    thread,
    keyed = false,
  }: { part: Extract<Part, { kind: 'tool' }>; thread: Thread | null; keyed?: boolean } = $props()
</script>

{#if part.state === 'asking' && part.result?.approval}
  {#key part.result.approval}
    {#if part.result.questions}
      <Questions id={part.result.approval} questions={part.result.questions} />
    {:else}
      <Approval {part} {thread} {keyed} />
    {/if}
  {/key}
{/if}
