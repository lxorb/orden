<script lang="ts">
  import { cubicOut } from 'svelte/easing'
  import { dur, fly, quietly } from '../../../platform/src/api'
  import type { AgentQuestion } from '../../../agent-protocol/src/api'
  import type { Activity } from './activity.svelte'

  const { activity, question }: { activity: Activity; question: AgentQuestion } = $props()
  let typed = $state('')
  const reply = (answer: string | null) => void activity.crate.reply(question.id, answer).catch(quietly)
</script>

<div class="question" transition:fly={{ y: -6, duration: dur(120), easing: cubicOut }}>
  <p class="summary">{question.message}</p>

  {#if question.kind === 'text'}
    <form
      class="line"
      onsubmit={(event) => {
        event.preventDefault()
        reply(typed)
      }}
    >
      <input bind:value={typed} placeholder={question.placeholder ?? ''} aria-label={question.message} />
    </form>
  {/if}

  <div class="rows orden-acts">
    <button class="orden-button is-quiet" onclick={() => reply(null)}> Dismiss </button>
    {#if question.kind === 'text'}
      <button class="orden-button" onclick={() => reply(typed)}> Send </button>
    {:else}
      {#each question.choices as choice (choice)}
        <button class="orden-button" onclick={() => reply(choice)}>
          {choice}
        </button>
      {/each}
    {/if}
  </div>
</div>

<style>
  .question {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    padding: var(--space-3);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface-3);
    font-family: var(--font-ui);
  }
  .summary {
    margin: 0;
    color: var(--text-strong);
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
  .line {
    display: flex;
    margin-top: var(--space-2);
  }
  .line input {
    flex: 1;
    min-width: 0;
  }
  .rows {
    flex-wrap: wrap;
    margin-top: var(--space-2);
  }
</style>
