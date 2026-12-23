<script lang="ts">
  import { onMount } from 'svelte'
  import { Glyph } from '../../../chat-kit/src/api'
  import { oneAtATime } from '../../../platform/src/api'
  import type { Hit } from '../shapes'
  import { firstLine } from './body'
  import { NO_ANSWER } from './found'
  import { onlyHere } from './here'
  import HitRow from './HitRow.svelte'
  import { host } from './host'
  import NothingHere from './NothingHere.svelte'
  import { remindWords } from './remind-times'
  import { type Reminder, reminders } from './reminders.svelte'
  import { savedIn } from './saved.svelte'
  import { store } from './source.svelte'
  import { tip } from './tips.svelte'

  const { which, roomy = false }: { which: 'activity' | 'saved'; roomy?: boolean } = $props()
  let activity = $state.raw<Hit[] | null>()
  const here = $derived(host().here(store().list))
  const savedHere = $derived(savedIn(here))
  const waitingHere = $derived(onlyHere(reminders.waiting, here))
  const wentHere = $derived(onlyHere(reminders.went, here))
  const mentions = $derived(onlyHere(activity ?? [], here))
  let missing = false
  const look = oneAtATime(async () => {
    const found = await store().search('mentions:me')
    missing = !found
    activity = found ?? activity ?? null
  })
  onMount(() => {
    void reminders.load()
    if (which !== 'activity') return
    void look()
    const ends = [
      store().heard((_, messages) => {
        const { me } = store()
        if (me && messages.some((one) => one.mentions.includes(me))) void look()
      }),
      store().watch(() => {
        if (missing) void look()
      }),
    ]
    return () => {
      for (const end of ends) end()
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
      {#if activity}
        <NothingHere {roomy} mood="bored" words="No mentions yet" hint="Messages that name you show up here." />
      {:else if activity === null}
        <NothingHere {roomy} mood="offline" words={NO_ANSWER} />
      {/if}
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
      {#if !waitingHere.length}<NothingHere
          {roomy}
          mood={roomy ? 'thinking' : 'sleepy'}
          words="Nothing saved yet"
          hint="Hold a message and choose Save message to find it here again."
        />{/if}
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
</style>
