<script lang="ts">
  import { AskCard, AskChoice } from '../../../chat-kit/src/api'
  import { replyTo } from '../chat-parts'
  import type { Question } from '../../../agent-protocol/src/api'

  const { id, question }: { id: string; question: Question } = $props()
  let picked = $state('')
  let typed = $state('')
  let answering = $state(false)
  const given = $derived(typed.trim() || picked)
  async function reply(answer: string | null) {
    if (answering || answer === '') return
    answering = true
    await replyTo(id, answer).catch(() => (answering = false))
  }
  function pick(option: string) {
    picked = option
    typed = ''
    void reply(option)
  }
  function onKey(event: KeyboardEvent) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    void reply(given)
  }
</script>

<AskCard>
  <p dir="auto">{question.words}</p>
  {#each question.options as option, place (place)}
    <AskChoice label={option} on={picked === option} disabled={answering} onpick={() => pick(option)} />
  {/each}
  <input
    class="orden-field"
    placeholder={question.placeholder ?? (question.options.length ? 'Other' : '')}
    aria-label={question.words}
    disabled={answering}
    bind:value={typed}
    oninput={() => (picked = '')}
    onkeydown={onKey}
  />
  {#snippet answers()}
    <button class="orden-button" disabled={answering || !given} onclick={() => void reply(given)}>Send</button>
    <button class="orden-button is-quiet" disabled={answering} onclick={() => void reply(null)}>Dismiss</button>
  {/snippet}
</AskCard>
