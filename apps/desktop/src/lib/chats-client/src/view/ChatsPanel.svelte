<script lang="ts">
  import { onMount } from 'svelte'
  import { localNumber } from '../../../platform/src/api'
  import type { ChatEntry, Hit } from '../shapes'
  import ChatMark from './ChatMark.svelte'
  import { onlyHere } from './here'
  import { host } from './host'
  import { Glyph } from '../../../chat-kit/src/api'
  import { Select } from '../../../ui-controls/src/api'
  import { chatName, nameChat } from './open'
  import type { ChatCategory } from '@orden/chats/wire'
  import {
    categoryMenu,
    folding,
    grouped,
    inSpace,
    listMenu,
    makeChatIn,
    MOVE_ICON,
    moveRows,
    namedCategory,
    placeBefore,
    renamedCategory,
  } from './categories.svelte'
  import { chatsView } from './chats-view.svelte'
  import { unreadCount } from '../unread'
  import { messagesFor } from './found'
  import { chatRowMenu, renamed } from './row-menu'
  import { CountBadge, longPress, menu, selectAll } from '../../../ui-kit/src/api'
  import type { Who } from '@orden/chats'
  import { Avatar } from '../../../faces/src/api'
  import { firstLine } from './body'
  import { faceOf, nameOf } from './people'
  import { remindWords } from './remind-times'
  import { type Reminder, reminders } from './reminders.svelte'
  import { saved } from './saved.svelte'
  import { tip } from './tips.svelte'
  import { store } from './source.svelte'
  import { byPriority, isLevel, LEVELS, type Level } from '@orden/chats/priority'
  import { priorities } from '../priorities.svelte'
  import { startPriorities } from '../prioritise'
  import { levelWord } from '../level-words'
  import { Mascot, type Mood } from '../../../mascot/src/api'

  let showing = $state<'chats' | 'activity' | 'saved'>('chats')
  let activity = $state.raw<Hit[]>([])
  let activityRead = $state(false)
  let arranged = $state<'all' | 'priority'>('all')
  const here = $derived(host().here(store().list))
  const chats = $derived.by(() => {
    const asked = chatsView.query.trim().toLowerCase()
    return [...here]
      .sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0))
      .filter((one) => (one.name ?? '').toLowerCase().includes(asked))
  })
  if (__AI__) startPriorities()
  const byLevel = $derived.by(() => {
    if (!priorities.on || arranged !== 'priority') return { pending: [], rest: [] }
    const ranked = chats.map((entry) => ({
      entry,
      level: priorities.levelOf(entry.id),
      since: entry.lastAt,
    }))
    return {
      pending: ranked.filter((one) => unreadCount(one.entry, now) > 0).sort(byPriority),
      rest: ranked.filter((one) => unreadCount(one.entry, now) === 0),
    }
  })
  function moved(entry: ChatEntry, value: string) {
    if (!isLevel(value)) return
    priorities.reassign(entry.id, value, { title: entry.name ?? '', from: '', words: '' })
  }
  const mentions = $derived(here.reduce((sum, one) => sum + one.mentions, 0))
  const now = Date.now()
  let hits = $state.raw<Hit[]>([])
  const hitsHere = $derived(onlyHere(hits, here))
  const savedHere = $derived(
    onlyHere(
      saved.list.filter((one) => !store().blocked.some((who) => who === one.author)),
      here,
    ),
  )
  $effect(() => {
    const asked = chatsView.query.trim()
    if (!asked) {
      hits = []
      return
    }
    const timer = setTimeout(() => {
      void messagesFor(asked).then((found) => {
        if (chatsView.query.trim() === asked) hits = found
      })
    }, 200)
    return () => clearTimeout(timer)
  })
  const spaceHere = $derived(host().spaceId() ?? here[0]?.space ?? null)
  const categories = $derived(inSpace(store().categories, spaceHere))
  const groups = $derived(grouped(chats, categories))
  const writes = $derived(host().makesIn() !== null)
  let dragging: { kind: 'chat' | 'category'; id: string } | null = null
  let over = $state<string | null>(null)
  function rowRows(chat: ChatEntry) {
    const rows = chatRowMenu(chat)
    if (!writes || !categories.length) return rows
    const moving = {
      label: 'Move to category',
      icon: MOVE_ICON,
      run: () => undefined,
      more: () => Promise.resolve(moveRows(chat, categories)),
    }
    return [...rows.slice(0, 1), moving, ...rows.slice(1)]
  }
  function emptyMenu(event: MouseEvent) {
    if (showing !== 'chats' || (event.target as Element | null)?.closest('button, input, a, .head, label')) return
    const rows = listMenu(writes)
    if (!rows.length) return
    event.preventDefault()
    menu.show(event, rows)
  }
  function rowMenu(event: MouseEvent, chat: ChatEntry) {
    event.preventDefault()
    menu.show(event, rowRows(chat))
  }
  function dragStart(event: DragEvent, kind: 'chat' | 'category', id: string) {
    if (!writes || !event.dataTransfer) return
    dragging = { kind, id }
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', id)
  }
  function dragOver(event: DragEvent, target: string) {
    if (!dragging) return
    event.preventDefault()
    over = target
  }
  function dropped(event: DragEvent, category: ChatCategory | null) {
    const moving = dragging
    dragging = null
    over = null
    if (!moving) return
    event.preventDefault()
    if (moving.kind === 'chat') {
      const chat = chats.find((one) => one.id === moving.id)
      if (chat && (chat.category ?? null) !== (category?.id ?? null))
        void store().fileChat(chat.id, category?.id ?? null, null)
      return
    }
    if (category && category.id !== moving.id) {
      void store().changeCategory(moving.id, { place: placeBefore(categories, moving.id, category.id) })
    }
  }
  function seen(node: HTMLElement, on: boolean) {
    const look = (yes: boolean) => {
      if (yes) node.scrollIntoView({ block: 'nearest' })
    }
    look(on)
    return { update: look }
  }
  async function lookActive() {
    activity = await store().search('mentions:me')
    activityRead = true
  }
  const waitingHere = $derived(onlyHere(reminders.waiting, here))
  const wentHere = $derived(onlyHere(reminders.went, here))
  onMount(() => {
    void lookActive()
    void reminders.load()
  })
  function open(chat: ChatEntry | undefined, message?: string) {
    if (chat) host().openEntry(chat, message)
  }
  const chatOf = (id: string) => store().list.find((one) => one.id === id)
</script>

{#snippet found(chatId: string, message: string, author: Who, line: string)}
  {@const chat = chatOf(chatId)}
  <button
    type="button"
    class="orden-row"
    aria-label={`${nameOf(author, [], chat?.space ?? null)}: ${line}`}
    onclick={() => open(chat, message)}
  >
    <span class="orden-row-mark"><Avatar face={faceOf(author, [], chat?.space ?? null)} size={20} /></span>
    <span class="orden-row-label">{line}</span>
    <span class="orden-row-meta">{chat?.name ?? ''}</span>
  </button>
{/snippet}

{#snippet row(chat: ChatEntry)}
  {@const muted = chat.mutedUntil !== null && chat.mutedUntil > now}
  {@const count = unreadCount(chat, now)}
  {@const unread = count > 0}
  {@const on = host().isOpen(chat)}
  {#if chatsView.renaming === chat.id}
    {@render namer(
      chat.name ?? 'Chat',
      'Rename',
      (typed) => {
        if (chatsView.renaming === chat.id) void renamed(chat, typed)
      },
      () => (chatsView.renaming = null),
    )}
  {:else}<button
      type="button"
      class="orden-row entry"
      class:unread
      class:muted
      class:is-on={on}
      disabled={!host().opens(chat)}
      draggable={writes}
      use:seen={on}
      onclick={() => open(chat)}
      ondragstart={(event) => dragStart(event, 'chat', chat.id)}
      oncontextmenu={(event) => rowMenu(event, chat)}
      use:longPress={(event) => menu.show(event, rowRows(chat))}
    >
      <span class="orden-row-mark"><ChatMark path={chat.path} /></span>
      <span class="orden-row-label">{chat.name ?? 'Chat'}</span>
      {#if chat.mentions && !muted}
        <CountBadge count={chat.mentions} red />
      {:else if unread}
        <span class="orden-row-meta count">{localNumber(count)}</span>
      {/if}
    </button>{/if}
{/snippet}

{#snippet reminder(one: Reminder)}
  {@const chat = chatOf(one.chat)}
  <div class="reminder">
    <button
      type="button"
      class="orden-row"
      aria-label={`${one.line}: ${remindWords(one.at)}`}
      onclick={() => open(chat, one.message)}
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

{#snippet none(mood: Mood, words: string)}
  <div class="none">
    <Mascot {mood} size={32} />
    <p>{words}</p>
  </div>
{/snippet}

{#snippet namer(value: string, label: string, commit: (typed: string) => void, cancel: () => void)}
  <input
    class="orden-field namer"
    {value}
    aria-label={label}
    use:selectAll
    onkeydown={(event) => {
      if (event.key === 'Enter') {
        event.preventDefault()
        commit(event.currentTarget.value)
      } else if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        cancel()
      }
    }}
    onblur={(event) => commit(event.currentTarget.value)}
  />
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="chats" oncontextmenu={emptyMenu} use:longPress={emptyMenu}>
  <label class="orden-field find">
    <Glyph name="hash" />
    <input bind:value={chatsView.query} type="search" aria-label="Search" placeholder="Search" />
  </label>

  {#if showing === 'chats' && priorities.on}
    <div class="orden-segmented arranged" role="radiogroup" aria-label="Chats">
      {#each [['all', 'All'], ['priority', 'By priority']] as const as [way, label] (way)}
        <button
          type="button"
          role="radio"
          aria-checked={arranged === way}
          class:on={arranged === way}
          onclick={() => (arranged = way)}>{label}</button
        >
      {/each}
    </div>
  {/if}

  {#snippet ranked(one: { entry: ChatEntry; level: Level | null })}
    {@const count = unreadCount(one.entry, now)}
    <div class="ranked" class:unread={count > 0}>
      <button
        type="button"
        class="orden-row entry"
        onclick={() => open(one.entry)}
        oncontextmenu={(event) => rowMenu(event, one.entry)}
        use:longPress={(event) => menu.show(event, chatRowMenu(one.entry))}
      >
        <span class="orden-row-mark"><ChatMark path={one.entry.path} /></span>
        <span class="orden-row-label">{one.entry.name ?? 'Chat'}</span>
        {#if count}<span class="orden-row-meta count">{localNumber(count)}</span>{/if}
      </button>
      <span class="level">
        <Select
          plain
          label="Priority"
          placeholder="-"
          value={one.level ?? ''}
          options={LEVELS.map((level) => ({ value: level, label: levelWord(level) }))}
          onchange={(next: string) => moved(one.entry, next)}
        />
      </span>
    </div>
  {/snippet}

  {#if showing === 'chats' && priorities.on && arranged === 'priority'}
    <p class="orden-section">Pending</p>
    {#each byLevel.pending as one (one.entry.id)}
      {@render ranked(one)}
    {/each}
    <p class="orden-section">Everything else</p>
    {#each byLevel.rest as one (one.entry.id)}
      {@render ranked(one)}
    {/each}
  {:else if showing === 'chats'}
    <button
      type="button"
      class="orden-row"
      onclick={() => {
        showing = 'activity'
        void lookActive()
      }}
    >
      <span class="orden-row-mark"><Glyph name="mention" /></span>
      <span class="orden-row-label">Activity</span>
      <CountBadge count={mentions} />
    </button>
    <button type="button" class="orden-row" onclick={() => (showing = 'saved')}>
      <span class="orden-row-mark"><Glyph name="saved" /></span>
      <span class="orden-row-label">Saved</span>
      {#if savedHere.length + waitingHere.length}<span class="orden-row-meta"
          >{localNumber(savedHere.length + waitingHere.length)}</span
        >{/if}
    </button>

    <div class="list" role="list">
      {#each groups as group (group.category?.id ?? '')}
        {@const category = group.category}
        {@const folded = category !== null && folding.has(category.id)}
        <div
          class="group"
          class:over={over === (category?.id ?? '')}
          role="listitem"
          ondragenter={(event) => dragOver(event, category?.id ?? '')}
          ondragover={(event) => dragOver(event, category?.id ?? '')}
          ondragleave={() => (over = null)}
          ondrop={(event) => dropped(event, category)}
        >
          {#if category === null}
            <div class="orden-section">
              Chats
              {#if writes}
                <button type="button" class="orden-glyph is-add" aria-label="New chat" onclick={() => makeChatIn(null)}
                  ><Glyph name="plus" /></button
                >
              {/if}
            </div>
          {:else if chatsView.renamingCategory === category.id}
            {@render namer(
              category.name,
              'Rename category',
              (typed) => void renamedCategory(category, typed),
              () => (chatsView.renamingCategory = null),
            )}
          {:else}
            <div class="head" draggable={writes} ondragstart={(event) => dragStart(event, 'category', category.id)}>
              <button
                type="button"
                class="fold"
                aria-expanded={!folded}
                onclick={() => folding.toggle(category.id)}
                oncontextmenu={(event) => {
                  if (!writes) return
                  event.preventDefault()
                  menu.show(event, categoryMenu(category, categories))
                }}
                use:longPress={(event) => writes && menu.show(event, categoryMenu(category, categories))}
              >
                <span class="chevron" class:folded><Glyph name="chevron" /></span>
                <span class="name">{category.name}</span>
              </button>
              {#if writes}
                <button
                  type="button"
                  class="orden-glyph is-add"
                  aria-label={`New chat in ${category.name}`}
                  onclick={() => makeChatIn(category.id)}><Glyph name="plus" /></button
                >
              {/if}
            </div>
          {/if}
          {#if chatsView.naming !== null && chatsView.category === (category?.id ?? null)}
            {@render namer(
              chatName(host().freeName(chatsView.naming, 'Chat.chat')),
              'New chat',
              (typed) => void nameChat(typed),
              () => {
                chatsView.naming = null
                chatsView.category = null
              },
            )}
          {/if}
          {#each folded ? group.chats.filter((one) => host().isOpen(one) || unreadCount(one, now) > 0) : group.chats as chat (chat.id)}
            {@render row(chat)}
          {/each}
        </div>
      {/each}
      {#if chatsView.namingCategory}
        {@render namer(
          'New category',
          'New category',
          (typed) => void namedCategory(spaceHere, typed),
          () => (chatsView.namingCategory = false),
        )}
      {/if}
      {#if !chats.length && chatsView.naming === null && store().ready}
        {#if chatsView.query.trim()}
          {#if !hitsHere.length}{@render none('shrug', 'Nothing found')}{/if}
        {:else}
          {@render none('happy', 'No chats in this space yet')}
        {/if}
      {/if}
    </div>
  {:else}
    <button type="button" class="orden-row back" onclick={() => (showing = 'chats')}>
      <span class="orden-row-mark orden-mirror"><Glyph name="left" /></span>
      <span class="orden-row-label">{showing === 'activity' ? 'Activity' : 'Saved'}</span>
    </button>
    {#if showing === 'activity'}
      {#if wentHere.length}
        <p class="orden-section">Reminders</p>
        {#each wentHere as one (one.id)}
          {@render reminder(one)}
        {/each}
        <p class="orden-section">Mentions</p>
      {/if}
      {#each onlyHere(activity, here) as one (`${one.chat}:${one.message.id}`)}
        {@render found(one.chat, one.message.id, one.message.author, firstLine(one.message.body))}
      {:else}
        {#if activityRead}{@render none('bored', 'No mentions yet')}{/if}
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
        {@render found(one.chat, one.message, one.author, one.line)}
      {:else}
        {#if !waitingHere.length}{@render none('sleepy', 'Nothing saved yet')}{/if}
      {/each}
    {/if}
  {/if}
  {#if showing === 'chats' && hitsHere.length}
    <p class="orden-section">Messages</p>
    {#each hitsHere as one (`${one.chat}:${one.message.id}`)}
      {@render found(one.chat, one.message.id, one.message.author, firstLine(one.message.body))}
    {/each}
  {/if}
</div>

<style>
  .chats {
    --glyph-size: var(--icon-md);
    display: flex;
    flex: 1;
    flex-direction: column;
  }
  :global([data-panel]) > .chats {
    margin-bottom: calc(-1 * var(--space-4));
    padding-bottom: var(--space-4);
  }
  .find {
    --glyph-size: 14px;
    margin: 0 0 var(--space-2);
    color: var(--muted);
  }
  .list {
    display: flex;
    flex-direction: column;
  }
  .group {
    display: flex;
    flex-direction: column;
    border-radius: var(--radius-row);
  }
  .group.over {
    background: var(--accent-soft);
  }
  .group > .orden-section {
    margin-top: var(--space-3);
  }
  .head {
    display: flex;
    align-items: center;
    margin-top: var(--space-3);
    padding-inline-end: var(--row-pad);
  }
  .fold {
    display: flex;
    flex: 1;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    min-height: var(--row-height-sm);
    padding: 0 var(--space-1);
    border: none;
    background: none;
    color: var(--muted);
    font: var(--weight-strong) var(--text-xs) var(--font-ui);
    letter-spacing: 0.06em;
    text-transform: uppercase;
    cursor: default;
  }
  .fold:hover {
    color: var(--text-strong);
  }
  .fold .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .chevron {
    --glyph-size: 12px;
    display: grid;
    transition: rotate var(--dur-fast) var(--ease-out);
  }
  .chevron.folded {
    rotate: -90deg;
  }
  :root:not([data-touch]) .head:not(:hover, :focus-within) .is-add {
    opacity: 0;
  }
  .namer {
    margin: 0 0 var(--space-1);
  }
  .entry {
    position: relative;
    color: var(--muted);
  }
  .entry.unread {
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  .entry.is-on {
    color: var(--text-strong);
  }
  .entry.unread:not(.muted, .is-on)::before {
    content: '';
    position: absolute;
    top: 50%;
    inset-inline-start: calc(-1 * var(--space-1));
    width: var(--space-1);
    height: var(--space-2);
    border-start-end-radius: var(--space-1);
    border-end-end-radius: var(--space-1);
    background: var(--text-strong);
    translate: 0 -50%;
  }
  .entry.muted {
    opacity: 0.55;
  }
  .count {
    font-variant-numeric: tabular-nums;
  }
  .arranged {
    margin: 0 0 var(--space-2);
  }
  .ranked {
    display: flex;
    align-items: center;
    gap: var(--space-1);
  }
  .ranked .entry {
    flex: 1;
    min-width: 0;
  }
  .ranked.unread .entry {
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  .level {
    flex: none;
    max-width: 7.5em;
  }
  .back {
    color: var(--muted-strong);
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
