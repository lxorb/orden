<script lang="ts">
  import type { Ask } from '../../../agent-protocol/src/api'
  import type { Part } from '../../../ai-providers/src/api'
  import Approval from './Approval.svelte'
  import Question from './Question.svelte'

  const { ask, part }: { ask: Ask; part?: Extract<Part, { kind: 'tool' }> | null | undefined } = $props()
</script>

{#if ask.question}
  <Question id={ask.id} question={ask.question} />
{:else}
  <Approval {ask} {part} />
{/if}
