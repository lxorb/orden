<script lang="ts">
  import { AskCard } from '../../../chat-kit/src/api'
  import { alwaysOffered, crateAnswers } from '../chat-parts'
  import type { Part, Thread } from '../../../ai-providers/src/api'
  import { workspace } from '../../../workspace/src/api'
  import Asked from './Asked.svelte'
  import { bareName, objectOf } from '../verbs'
  import { shortcuts } from '../../../shortcuts/src/api'

  const {
    part,
    thread,
    keyed = false,
  }: { part: Extract<Part, { kind: 'tool' }>; thread: Thread | null; keyed?: boolean } = $props()
  let given = $state(false)
  const approveKeys = $derived(keyed && shortcuts.keys('ai.approve'))
  const denyKeys = $derived(keyed && shortcuts.keys('ai.deny'))
  const root = $derived(workspace.spaces.find((one) => one.id === thread?.space)?.root ?? null)
  const asks = $derived.by(() => {
    const said = part.result?.asks?.trim()
    if (!said) return `${bareName(part.verb)} ${objectOf(part.args)}`.trim()
    return root ? said.split(`${root.replace(/[\\/]+$/, '')}/`).join('') : said
  })
  async function answer(allow: boolean, always = false) {
    const approval = part.result?.approval
    if (!approval || given) return
    given = true
    given = await crateAnswers.answer(approval, allow, always).catch(() => false)
  }
</script>

<AskCard>
  <p dir="auto">{asks}</p>
  <Asked {part} {thread} />
  {#snippet answers()}
    <button class="orden-button" disabled={given} onclick={() => void answer(true)}
      >Approve{#if approveKeys}<kbd class="orden-keys">{approveKeys}</kbd>{/if}</button
    >
    {#if thread && alwaysOffered(part.result?.category)}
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
