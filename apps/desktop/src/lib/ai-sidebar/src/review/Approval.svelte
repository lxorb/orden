<script lang="ts">
  import { AskCard } from '../../../chat-kit/src/api'
  import { alwaysOffered, chat, crateAnswers } from '../chat-parts'
  import type { Ask } from '../../../agent-protocol/src/api'
  import type { Part } from '../../../ai-providers/src/api'
  import { workspace } from '../../../workspace/src/api'
  import Asked from './Asked.svelte'
  import { latestAsked } from './asked-keys'
  import { shortcuts } from '../../../shortcuts/src/api'

  const { ask, part }: { ask: Ask; part?: Extract<Part, { kind: 'tool' }> | null | undefined } = $props()
  let given = $state(false)
  const keyed = $derived(ask.id === latestAsked(chat.head?.id))
  const approveKeys = $derived(keyed && shortcuts.keys('ai.approve'))
  const denyKeys = $derived(keyed && shortcuts.keys('ai.deny'))
  const space = $derived(ask.thread === undefined ? null : chat.spaceOf(ask.thread))
  const root = $derived(workspace.spaces.find((one) => one.id === space)?.root ?? null)
  const asks = $derived(root ? ask.summary.split(`${root.replace(/[\\/]+$/, '')}/`).join('') : ask.summary)
  async function answer(allow: boolean, always = false) {
    if (given) return
    given = true
    given = await crateAnswers.answer(ask.id, allow, always).catch(() => false)
  }
</script>

<AskCard>
  <p dir="auto">{asks}</p>
  {#if part}<Asked {part} {space} />{/if}
  {#snippet answers()}
    <button class="orden-button" disabled={given} onclick={() => void answer(true)}
      >Approve{#if approveKeys}<kbd class="orden-keys">{approveKeys}</kbd>{/if}</button
    >
    {#if ask.thread !== undefined && alwaysOffered(ask.category)}
      <button
        class="orden-button is-quiet"
        disabled={given}
        title="Always in this thread"
        onclick={() => void answer(true, true)}>Always</button
      >
    {/if}
    <button class="orden-button is-quiet" disabled={given} onclick={() => void answer(false)}
      >Deny{#if denyKeys}<kbd class="orden-keys">{denyKeys}</kbd>{/if}</button
    >
  {/snippet}
</AskCard>
