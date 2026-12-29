<script lang="ts">
  import type { Ask } from '../../../agent-protocol/src/api'
  import type { Part } from '../../../ai-providers/src/api'
  import Approval from './Approval.svelte'
  import Questions from './Questions.svelte'

  const { ask, part }: { ask: Ask; part?: Extract<Part, { kind: 'tool' }> | null | undefined } = $props()
</script>

{#if ask.questions}
  <Questions id={ask.id} questions={ask.questions} />
{:else}
  <Approval {ask} {part} />
{/if}
