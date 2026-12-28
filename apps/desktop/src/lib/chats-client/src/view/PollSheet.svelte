<script lang="ts">
  import { FEWEST_ANSWERS, LONGEST_ANSWER, LONGEST_QUESTION, MOST_ANSWERS } from '@orden/chats/limits'
  import { Segmented, Sheet } from '../../../ui-controls/src/api'
  import { pollKeyOf } from '../shapes'
  import type { ChatPage } from './chat.svelte'
  import { stretch } from './when'

  interface Written {
    question: string
    answers: string[]
    several: boolean
    ends: number | null
  }
  const { page }: { page: ChatPage } = $props()
  const HOUR = 60 * 60 * 1000
  const ENDS = [
    { label: stretch(1, 'hour'), value: HOUR },
    { label: stretch(1, 'day'), value: 24 * HOUR },
    { label: stretch(3, 'day'), value: 72 * HOUR },
    { label: stretch(1, 'week'), value: 7 * 24 * HOUR },
    { label: 'Never', value: null },
  ] as const
  const NEW: Written = { question: '', answers: ['', ''], several: false, ends: 24 * HOUR }
  const UNWRITTEN = JSON.stringify(NEW)
  const from = $derived(pollKeyOf(page.id))
  const { question, answers, several, ends } = $derived(JSON.parse(page.drafts.of(from, UNWRITTEN)) as Written)
  const filled = $derived(answers.map((one) => one.trim()).filter(Boolean))
  const ready = $derived(question.trim().length > 0 && filled.length >= FEWEST_ANSWERS)
  function write(change: Partial<Written>) {
    page.drafts.keep(from, JSON.stringify({ question, answers, several, ends, ...change }), UNWRITTEN)
  }
  function typed(index: number, value: string) {
    const next = answers.map((one, at) => (at === index ? value : one))
    write({ answers: next.at(-1)?.trim() && next.length < MOST_ANSWERS ? [...next, ''] : next })
  }
  function send() {
    if (!ready) return
    const closing = ends === null ? {} : { ends: Date.now() + ends }
    void page.post('', { poll: { question: question.trim(), answers: filled, several, ...closing }, from })
    page.polling = false
  }
</script>

<Sheet source="chat" open title="Create poll" onclose={() => (page.polling = false)}>
  <div class="poll">
    <!-- svelte-ignore a11y_autofocus -->
    <input
      class="orden-field"
      value={question}
      maxlength={LONGEST_QUESTION}
      placeholder="Question"
      aria-label="Question"
      oninput={(event) => write({ question: event.currentTarget.value })}
      autofocus
    />
    {#each answers as answer, index (index)}
      <input
        class="orden-field"
        value={answer}
        maxlength={LONGEST_ANSWER}
        placeholder="Answer"
        aria-label="Answer"
        oninput={(event) => typed(index, event.currentTarget.value)}
        onkeydown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) send()
        }}
      />
    {/each}
    <button type="button" class="row" role="switch" aria-checked={several} onclick={() => write({ several: !several })}>
      <span>Several answers</span>
      <span class="orden-switch" class:on={several} aria-hidden="true"></span>
    </button>
    <Segmented label="Poll" options={ENDS} value={ends} onpick={(ends: Written['ends']) => write({ ends })} />
    <button type="button" class="orden-button send" disabled={!ready} onclick={send}>Send</button>
  </div>
</Sheet>

<style>
  .poll {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-4) var(--space-4);
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    margin-top: var(--space-1);
    padding: var(--space-1) 0;
    border: none;
    background: none;
    color: var(--text);
    font: inherit;
    text-align: start;
  }
  .send {
    align-self: flex-end;
    margin-top: var(--space-2);
  }
</style>
