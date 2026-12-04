<script lang="ts">
  import { onMount } from 'svelte'
  import { Glyph } from '../../../chat-kit/src/api'
  import { Mascot, type Mood } from '../../../mascot/src/api'
  import { EmptyState } from '../../../phone-kit/src/api'
  import type { Hit } from '../shapes'
  import { firstLine } from './body'
  import { onlyHere } from './here'
  import HitRow from './HitRow.svelte'
  import { host } from './host'
  import { remindWords } from './remind-times'
  import { type Reminder, reminders } from './reminders.svelte'
  import { saved } from './saved.svelte'
  import { store } from './source.svelte'
  import { tip } from './tips.svelte'

  const { which, roomy = false }: { which: 'activity' | 'saved'; roomy?: boolean } = $props()
  let activity = $state.raw<Hit[]>([])
  let read = $state(false)
  const here = $derived(host().here(store().list))
  const savedHere = $derived(
    onlyHere(
      saved.list.filter((one) => !store().blocked.some((who) => who === one.author)),
      here,
    ),
  )
  const waitingHere = $derived(onlyHere(reminders.waiting, here))
  const wentHere = $derived(onlyHere(reminders.went, here))
  const mentions = $derived(onlyHere(activity, here))
  onMount(() => {
    void reminders.load()
    if (which === 'activity') {
      void store()
        .search('mentions:me')
        .then((found) => {
          activity = found
          read = true
        })
    }
  })
  function open(chat: string, message?: string) {
    const entry = store().list.find((one) => one.id === chat)
    if (entry) host().openEntry(entry, message)
  }
</script>

{#snippet reminder(one: Reminder)}
  {@const chat = store().list.find((entry) => entry.id === one.chat)}
  <div class="reminder">
    <button
      type="button"
      class="orden-row"
      aria-label={`${one.line}: ${remindWords(one.at)}`}
      onclick={() => open(one.chat, one.message)}
    >
      <span class="orden-row-mark"><Glyph name="clock" /></span>
      <span class="orden-row-label">{one.line || (chat?.name ?? '')}</span>
      <span class="orden-row-meta">{remindWords(one.at)}</span>
    </button>
    <button
      type="button"
      class="orden-glyph cancel"
      aria-label={one.sentAt === null ? 'Cancel reminder' : 'Dismiss reminder'}
      use:tip={() => (one.sentAt === null ? 'Cancel reminder' : 'Dismiss reminder')}
      onclick={() => void reminders.cancel(one.id)}><Glyph name="close" /></button
    >
  </div>
{/snippet}

{#snippet none(mood: Mood, words: string, hint: string)}
  {#if roomy}
    <EmptyState {mood} {words} {hint} />
  {:else}
    <div class="none">
      <Mascot {mood} size={32} />
      <p>{words}</p>
    </div>
  {/if}
{/snippet}

<div class="kept" class:roomy data-chat-kept={which}>
  {#if which === 'activity'}
    {#if wentHere.length}
      <p class="orden-section">Reminders</p>
      {#each wentHere as one (one.id)}
        {@render reminder(one)}
      {/each}
      <p class="orden-section">Mentions</p>
    {/if}
    {#each mentions as one (`${one.chat}:${one.message.id}`)}
      <HitRow
        chat={one.chat}
        author={one.message.author}
        line={firstLine(one.message.body)}
        {roomy}
        onopen={() => open(one.chat, one.message.id)}
      />
    {:else}
      {#if read}{@render none('bored', 'No mentions yet', 'Messages that name you show up here.')}{/if}
    {/each}
  {:else}
    {#if waitingHere.length}
      <p class="orden-section">Reminders</p>
      {#each waitingHere as one (one.id)}
        {@render reminder(one)}
      {/each}
      {#if savedHere.length}<p class="orden-section">Saved</p>{/if}
    {/if}
    {#each savedHere as one (`${one.chat}:${one.message}`)}
      <HitRow chat={one.chat} author={one.author} line={one.line} {roomy} onopen={() => open(one.chat, one.message)} />
    {:else}
      {#if !waitingHere.length}{@render none(
          roomy ? 'thinking' : 'sleepy',
          'Nothing saved yet',
          'Hold a message and choose Save message to find it here again.',
        )}{/if}
    {/each}
  {/if}
</div>

<style>
  .kept {
    --glyph-size: var(--icon-md);
    display: flex;
    flex-direction: column;
  }
  .kept.roomy {
    margin-inline: calc(-1 * var(--space-3));
  }
  .roomy .orden-section {
    margin-inline: var(--space-3);
  }
  .reminder {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .reminder .orden-row {
    flex: 1;
    min-width: 0;
  }
  .cancel {
    --glyph-size: 14px;
    flex: none;
    width: 24px;
    height: 24px;
  }
  :global([data-touch]) .cancel {
    --glyph-size: var(--touch-mark);
    width: var(--touch-target);
    height: var(--touch-target);
  }
  .none {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-5);
    animation: none-in var(--dur-base) var(--ease-out) both;
  }
  .none p {
    margin: 0 var(--row-pad);
    color: var(--muted);
    font-size: var(--text-row);
    text-align: center;
  }
  @keyframes none-in {
    from {
      opacity: 0;
    }
  }
</style>
