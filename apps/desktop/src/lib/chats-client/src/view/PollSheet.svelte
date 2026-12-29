<script lang="ts">
  import { FEWEST_ANSWERS, LONGEST_ANSWER, LONGEST_QUESTION, MOST_ANSWERS } from '@orden/chats/limits'
  import { tick } from 'svelte'
  import { Select, Setting, Sheet, SwitchSetting } from '../../../ui-controls/src/api'
  import { Cross } from '../../../ui-kit/src/api'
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
    { label: stretch(1, 'hour'), value: String(HOUR) },
    { label: stretch(1, 'day'), value: String(24 * HOUR) },
    { label: stretch(3, 'day'), value: String(72 * HOUR) },
    { label: stretch(1, 'week'), value: String(7 * 24 * HOUR) },
    { label: 'Never', value: 'never' },
  ]
  const NEW: Written = { question: '', answers: ['', ''], several: false, ends: 24 * HOUR }
  const UNWRITTEN = JSON.stringify(NEW)
  const from = $derived(pollKeyOf(page.id))
  const { question, answers, several, ends } = $derived(JSON.parse(page.drafts.of(from, UNWRITTEN)) as Written)
  const filled = $derived(answers.map((one) => one.trim()).filter(Boolean))
  const ready = $derived(question.trim().length > 0 && filled.length >= FEWEST_ANSWERS)
  function write(change: Partial<Written>) {
    page.drafts.keep(from, JSON.stringify({ question, answers, several, ends, ...change }), UNWRITTEN)
  }
  function answered(next: string[]) {
    const wanting = next.length < FEWEST_ANSWERS || (next.at(-1)?.trim() && next.length < MOST_ANSWERS)
    write({ answers: wanting ? [...next, ''] : next })
  }
  async function remove(index: number, cross: HTMLElement) {
    const field = cross.parentElement?.querySelector('input')
    answered(answers.filter((_, at) => at !== index))
    await tick()
    if (!cross.isConnected) field?.focus()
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
    <div class="answers">
      {#each answers as answer, index (index)}
        <div class="answer">
          <input
            class="orden-field"
            value={answer}
            maxlength={LONGEST_ANSWER}
            placeholder="Answer"
            aria-label="Answer"
            oninput={(event) => answered(answers.map((one, at) => (at === index ? event.currentTarget.value : one)))}
            onkeydown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) send()
            }}
          />
          {#if answer}
            <button
              type="button"
              class="remove orden-glyph"
              title="Remove"
              aria-label="Remove"
              onclick={(event) => void remove(index, event.currentTarget)}><Cross /></button
            >
          {/if}
        </div>
      {/each}
    </div>
    <div class="settings">
      <SwitchSetting label="Several answers" on={several} onchange={(several: boolean) => write({ several })} />
      <Setting label="Ends">
        <Select
          plain
          label="Ends"
          value={ends === null ? 'never' : String(ends)}
          options={ENDS}
          onchange={(next: string) => write({ ends: next === 'never' ? null : Number(next) })}
        />
      </Setting>
    </div>
    <button type="button" class="orden-button send" disabled={!ready} onclick={send}>Send</button>
  </div>
</Sheet>

<style>
  .poll {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: 0 var(--space-2) var(--space-1);
  }
  .answers {
    display: grid;
    gap: var(--space-2);
  }
  .answer {
    display: grid;
    align-items: center;
  }
  .answer > * {
    grid-area: 1 / 1;
  }
  .answer > input:not(:last-child) {
    padding-inline-end: var(--touch-target);
  }
  .remove {
    justify-self: end;
    height: calc(100% - 2px);
    margin-inline-end: 1px;
  }
  .settings {
    padding-inline: var(--space-3);
    border-radius: var(--radius-md);
    background: var(--surface-2);
  }
  .settings > :global(:not(:first-child)) {
    border-block-start: 1px solid var(--line);
  }
  :global([data-touch]) .settings > :global(*) {
    min-height: var(--touch-row);
    font-size: var(--touch-text);
  }
  .send {
    align-self: flex-end;
  }
</style>
