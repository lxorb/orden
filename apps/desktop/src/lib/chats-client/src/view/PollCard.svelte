<script lang="ts">
  import type { Who } from '@orden/chats'
  import type { Shown } from '../shapes'
  import { localDate, localNumber } from '../../../platform/src/api'
  import type { ChatPage } from './chat.svelte'
  import { Glyph } from '../../../chat-kit/src/api'
  import { nameOf } from './people'
  import { tip } from './tips.svelte'

  const { message, page, space, canVote }: { message: Shown; page: ChatPage; space: string | null; canVote: boolean } =
    $props()
  const poll = $derived(message.poll)
  const ended = $derived(poll?.ends !== undefined && poll.ends <= Date.now())
  const closable = $derived(!ended && canVote && message.author === page.me && !message.sending)
  const voters = $derived(Object.entries(poll?.votes ?? {}) as [Who, number[]][])
  const mine = $derived(page.me ? (poll?.votes[page.me] ?? []) : [])
  const counts = $derived((poll?.answers ?? []).map((_, index) => voters.filter(([, chose]) => chose.includes(index))))
  const tally = $derived(counts.map((one) => one.length))
  const most = $derived(tally.reduce((high, one) => Math.max(high, one), 1))
  function choose(index: number) {
    if (!poll || ended || !canVote) return
    const has = mine.includes(index)
    const next = poll.several
      ? has
        ? mine.filter((one) => one !== index)
        : [...mine, index].sort((a, b) => a - b)
      : has
        ? []
        : [index]
    page.vote(message, next)
  }
</script>

{#if poll}
  <div class="poll">
    <p class="question"><Glyph name="poll" /> {poll.question}</p>
    {#each poll.answers as answer, index (index)}
      {@const who = counts[index] ?? []}
      <button
        type="button"
        class="answer"
        class:mine={mine.includes(index)}
        disabled={ended || !canVote}
        aria-pressed={mine.includes(index)}
        use:tip={() => who.map(([one]) => nameOf(one, page.members, space)).join(', ')}
        onclick={() => choose(index)}
      >
        <span class="fill" style:width="{((tally[index] ?? 0) / most) * 100}%"></span>
        <span class="words">{answer}</span>
        <span class="count">{localNumber(tally[index] ?? 0)}</span>
      </button>
    {/each}
    <div class="foot">
      <span class="voted">{localNumber(voters.length)} {voters.length === 1 ? 'voter' : 'voters'}</span>
      {#if poll.ends !== undefined}
        <span class="ends">
          <Glyph name="clock" />
          {ended ? 'Ended' : 'Ends'}
          {localDate(poll.ends, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
        </span>
      {/if}
      {#if closable}
        <button type="button" class="end" onclick={() => page.closePoll(message)}>End poll</button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .poll {
    width: min(380px, 100%);
    margin-top: var(--space-1);
    padding: var(--space-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--surface-2);
  }
  .question {
    --glyph-size: 14px;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0 0 var(--space-2);
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  .answer {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    min-height: 32px;
    margin-top: 6px;
    padding: 0 var(--space-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-row);
    overflow: hidden;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    text-align: start;
    cursor: default;
    transition: border-color var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .answer:hover:not(:disabled) {
      border-color: var(--accent-line);
    }
  }
  .answer.mine {
    border-color: var(--accent);
  }
  .fill {
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    background: var(--accent-soft);
    transition: width var(--dur-slow) var(--ease-out);
  }
  @media (forced-colors: active) {
    .fill {
      border-block-end: 3px solid Highlight;
    }
  }
  .words,
  .count {
    position: relative;
  }
  .words {
    flex: 1;
    min-width: 0;
  }
  .count {
    color: var(--muted);
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  .foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
    margin-top: var(--space-2);
    color: var(--muted);
    font-size: var(--text-xs);
  }
  .ends {
    --glyph-size: 12px;
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }
  .end {
    margin-inline-start: auto;
    padding: 2px var(--space-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    background: none;
    color: var(--text);
    font: inherit;
  }
  @media (hover: hover) {
    .end:hover {
      border-color: var(--accent-line);
    }
  }
  :global([data-touch]) .end {
    min-height: var(--touch-target);
  }
</style>
