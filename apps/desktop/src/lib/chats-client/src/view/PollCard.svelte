<script lang="ts">
  import type { Who } from '@orden/chats'
  import type { Shown } from '../shapes'
  import { Avatar } from '../../../faces/src/api'
  import { localDate, localNumber } from '../../../platform/src/api'
  import type { ChatPage } from './chat.svelte'
  import { hasPassed } from './minute'
  import { tip } from './tips.svelte'

  const { message, page }: { message: Shown; page: ChatPage } = $props()
  const FACES = 3
  const poll = $derived(message.poll)
  const ended = $derived(poll?.ends !== undefined && hasPassed(poll.ends))
  const open = $derived(!ended && page.canPost)
  const closable = $derived(open && message.author === page.me && !message.sending)
  const votes = $derived(Object.entries(poll?.votes ?? {}) as [Who, number[]][])
  const mine = $derived(page.me ? (poll?.votes[page.me] ?? []) : [])
  const answers = $derived(
    (poll?.answers ?? []).map((words, index) => {
      const who = votes.filter(([, chose]) => chose.includes(index)).map(([one]) => one)
      return { words, who, share: who.length / Math.max(1, votes.length), mine: mine.includes(index) }
    }),
  )
  const checks = $derived(open || mine.length > 0)
  const most = $derived(Math.max(...answers.map((one) => one.who.length)))
  function choose(index: number, on: boolean) {
    const others = poll?.several ? mine.filter((one) => one !== index) : []
    page.vote(message, on ? [...others, index].sort((a, b) => a - b) : others)
  }
</script>

{#if poll}
  <div class="poll" role="group" aria-label={poll.question}>
    <p class="question">{poll.question}</p>
    <p class="about">{ended ? 'Final results' : poll.several ? 'Select one or more' : 'Select one'}</p>
    <div class="answers" class:has-checks={checks}>
      {#each answers as answer, index (index)}
        <label
          class="answer"
          class:orden-press={open}
          class:is-mine={answer.mine}
          class:is-behind={ended && answer.who.length < most}
          class:is-ahead={ended && answer.who.length > 0 && answer.who.length === most}
          use:tip={() => answer.who.map((one) => page.nameOf(one)).join(', ')}
        >
          <span class="fill" style:width="{answer.share * 100}%"></span>
          <span class="said">
            <span class="words">{answer.words}</span>
            <span class="orden-faces">
              {#each answer.who.slice(0, FACES) as one (one)}<Avatar face={page.faceOf(one)} size={16} />{/each}
            </span>
          </span>
          <span class="share">{localNumber(answer.share, { style: 'percent' })}</span>
          {#if checks}
            <input
              type="checkbox"
              class="check orden-checkbox"
              class:is-round={!poll.several}
              checked={answer.mine}
              disabled={!open}
              onchange={(event) => {
                choose(index, event.currentTarget.checked)
                event.currentTarget.checked = answer.mine
              }}
            />
          {/if}
        </label>
      {/each}
    </div>
    <div class="foot">
      <span class="voted">{localNumber(votes.length)} {votes.length === 1 ? 'voter' : 'voters'}</span>
      {#if poll.ends !== undefined}
        <span>
          {ended ? 'Ended' : 'Ends'}
          {localDate(poll.ends, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
        </span>
      {/if}
      {#if closable}
        <button type="button" class="end orden-text is-link" onclick={() => page.vote(message, mine, { close: true })}
          >End poll</button
        >
      {/if}
    </div>
  </div>
{/if}

<style>
  .poll {
    --reach: var(--space-3);
    width: min(420px, 100%);
    margin-top: var(--space-1);
    padding: var(--space-4);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--surface-2);
    container-type: inline-size;
  }
  :global([data-touch]) .poll {
    --reach: var(--space-4);
  }
  .question,
  .about {
    margin: 0;
  }
  .question {
    color: var(--text-strong);
    font-weight: var(--weight-strong);
    overflow-wrap: anywhere;
  }
  .about {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .answers {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--space-2);
    margin-block: var(--space-3) var(--reach);
    font-size: var(--text-row);
  }
  .answers.has-checks {
    grid-template-columns: minmax(0, 1fr) auto auto;
  }
  .answer {
    position: relative;
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: subgrid;
    align-items: center;
    padding: var(--space-3);
    border: 1px solid var(--line);
    border-radius: var(--radius-md);
    background: var(--surface);
    overflow: clip;
  }
  .answer > :not(.fill) {
    position: relative;
  }
  .fill {
    --veil: inherit;
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    background: linear-gradient(var(--veil), var(--veil)) var(--surface-3);
    transition: width var(--dur-slow) var(--ease-out);
  }
  .is-mine {
    border-color: var(--accent);
  }
  .is-mine .fill {
    background-color: var(--accent-soft);
  }
  .is-behind {
    color: var(--muted-strong);
  }
  .is-ahead .words {
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  :global(:root:not([data-pointing])) .answer:has(:focus-visible) {
    outline: var(--focus-ring);
    outline-offset: 2px;
  }
  .said {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  .words {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .share {
    color: var(--text-strong);
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
    text-align: end;
  }
  @container (max-width: 320px) {
    .said {
      grid-column: 1 / -1;
    }
    .share {
      grid-column: 1;
      text-align: start;
    }
  }
  .check {
    margin: 0;
    outline: none;
  }
  .check:disabled {
    opacity: 1;
  }
  .check:disabled:not(:checked) {
    visibility: hidden;
  }
  @media (forced-colors: active) {
    .fill {
      border-block-end: 3px solid Highlight;
    }
    .is-mine {
      border-color: Highlight;
    }
  }
  .foot {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) var(--space-3);
    color: var(--muted);
    font-size: var(--text-xs);
  }
  .end {
    margin-block: calc(-1 * var(--reach)) calc(-1 * var(--space-4));
    margin-inline: auto calc(-1 * var(--space-4));
    padding: var(--reach) var(--space-4) var(--space-4);
    color: var(--muted-strong);
    font-weight: var(--weight-strong);
  }
  :global([data-touch]) .end {
    min-height: var(--touch-target);
  }
</style>
