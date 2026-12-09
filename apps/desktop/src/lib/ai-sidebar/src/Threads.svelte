<script lang="ts">
  import Archive from 'lucide/dist/esm/icons/archive.mjs'
  import ArchiveRestore from 'lucide/dist/esm/icons/archive-restore.mjs'
  import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
  import Pin from 'lucide/dist/esm/icons/pin.mjs'
  import PinOff from 'lucide/dist/esm/icons/pin-off.mjs'
  import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
  import { deletesTyped } from './typed-delete'
  import { untrack } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { agentMarks } from '../../workspace/src/api'
  import { menu, scrollbar, Unloaded } from '../../ui-kit/src/api'
  import { dur, fly } from '../../platform/src/api'
  import type { Place } from '../../windows/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { agentRows } from '../../surfaces/src/api'
  import { ordered, stateOf, type ThreadHead } from '../../ai-providers/src/api'
  import { chat, openCodeSessions } from './chat-parts'
  import { opencodeOn } from '../../gates/src/api'
  import ChatRow from './ChatRow.svelte'
  import ChatWindow from './ChatWindow.svelte'

  const { rail = false, quiet = false }: { rail?: boolean; quiet?: boolean } = $props()
  let field = $state<HTMLInputElement>()
  let lit = $state(-1)
  function matches(one: ThreadHead, words: string[]): boolean {
    const text = `${one.title} ${one.words} ${one.model}`.toLowerCase()
    return words.every((word) => text.includes(word))
  }
  let archivedShown = $state(false)
  const stateIn = (one: ThreadHead) => chat.states.get(one.id) ?? stateOf(one)
  const found = $derived.by(() => {
    const words = chat.listQuery.toLowerCase().split(/\s+/).filter(Boolean)
    return chat.heads.filter((one) => matches(one, words))
  })
  const openCode = $derived(opencodeOn())
  const latest = (a: ThreadHead, b: ThreadHead) => b.updated - a.updated
  const before = $derived(openCode ? found.filter((one) => openCodeSessions.earlier(one)).sort(latest) : [])
  const current = $derived(openCode ? found.filter((one) => !openCodeSessions.earlier(one)) : found)
  const archived = $derived(current.filter((one) => stateIn(one) === 'archived').sort(latest))
  const active = $derived(ordered(current, chat.states, chat.unread))
  let earlierShown = $state(false)
  const shownArchived = $derived(archivedShown ? archived : [])
  const shownEarlier = $derived(earlierShown ? before : [])
  const rows = $derived([...active, ...shownArchived, ...shownEarlier])
  let upper = $state<{ reach: (index: number) => void }>()
  let lower = $state<{ reach: (index: number) => void }>()
  let oldest = $state<{ reach: (index: number) => void }>()
  function reach(index: number) {
    if (index < active.length) upper?.reach(index)
    else if (index < active.length + shownArchived.length) lower?.reach(index - active.length)
    else oldest?.reach(index - active.length - shownArchived.length)
  }
  $effect(() => {
    const last = Math.max(0, rows.length - 1)
    if (untrack(() => lit) > last) lit = last
  })
  $effect(() => {
    if (!rail && !untrack(() => quiet)) requestAnimationFrame(() => field?.focus())
  })
  function rowMenu(event: MouseEvent, one: ThreadHead) {
    menu.show(event, [
      { label: 'Rename', icon: Pencil, asks: true, run: () => void chat.rename(undefined, one.id) },
      {
        label: one.pinned ? 'Unpin' : 'Pin',
        icon: one.pinned ? PinOff : Pin,
        run: () => void chat.pin(one.id, !one.pinned),
      },
      {
        label: one.archived ? 'Unarchive' : 'Archive',
        icon: one.archived ? ArchiveRestore : Archive,
        run: () => toggleArchived(one),
      },
      { label: 'Delete', icon: Trash2, danger: true, run: () => void chat.remove(one.id) },
    ])
  }
  function toggleArchived(one: ThreadHead) {
    if (one.archived) chat.unarchive(one.id)
    else chat.archive(one.id)
  }
  function onKey(event: KeyboardEvent) {
    const one = rows[lit]
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      const from = lit < 0 ? (step === 1 ? -1 : 0) : lit
      lit = (from + step + rows.length) % Math.max(1, rows.length)
      reach(lit)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const chosen = one ?? rows[0]
      if (chosen) void chat.openThread(chosen.id)
    } else if (event.key === 'Delete' && one && !deletesTyped(event.currentTarget as HTMLInputElement)) {
      event.preventDefault()
      if (event.shiftKey) void chat.remove(one.id)
      else toggleArchived(one)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      chat.listing = false
      chat.focus()
    }
  }
</script>

{#snippet chatRow(one: ThreadHead, index: number, place: Place)}
  <ChatRow
    {place}
    head={one}
    state={stateIn(one)}
    unread={chat.unread.has(one.id)}
    open={one.id === chat.head?.id}
    lit={index === lit}
    role="option"
    onpoint={() => (lit = index)}
    onopen={() => void chat.openThread(one.id)}
    onpin={() => void chat.pin(one.id, !one.pinned)}
    onarchive={() => toggleArchived(one)}
    onmenu={(event: MouseEvent) => rowMenu(event, one)}
  />
{/snippet}

{#snippet archivedRow(one: ThreadHead, index: number, place: Place)}
  {@render chatRow(one, active.length + index, place)}
{/snippet}

{#snippet earlierRow(one: ThreadHead, index: number, place: Place)}
  {@render chatRow(one, active.length + shownArchived.length + index, place)}
{/snippet}

<div class="threads" in:fly={{ y: rail ? 0 : -6, duration: dur(150), easing: cubicOut }}>
  <div class="top">
    {#if rail}
      <button
        class="new"
        aria-label="New chat"
        {@attach shortcuts.tip('New chat', 'ai.new')}
        onclick={() => chat.newThread()}
      >
        <svg viewBox="0 0 13 13" aria-hidden="true"
          ><path
            d="M10.9 6.9v3.1a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V3.1a1 1 0 0 1 1-1h3.1M9.3 1.8l1.9 1.9-4.6 4.6-2.5.6.6-2.5z"
          /></svg
        >
        <span>New chat</span>
      </button>
    {/if}
    <div class="find orden-field">
      <svg class="orden-field-mark" viewBox="0 0 13 13" aria-hidden="true"
        ><path d="M5.8 2.2a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 1 0 0-7.2zM8.4 8.4l2.6 2.6" /></svg
      >
      <input
        bind:this={field}
        bind:value={chat.listQuery}
        placeholder="Search chats"
        aria-label="Search chats"
        onkeydown={onKey}
        oninput={() => (lit = 0)}
      />
    </div>
  </div>
  <ul class="list" role="listbox" use:scrollbar onpointerleave={() => (lit = -1)}>
    {#if agentMarks.heard && !chat.listQuery}
      {#await agentRows() then AgentRows}
        <AgentRows
          open={agentMarks.open}
          onopen={(agent: string) => {
            agentMarks.open = agent
            chat.listing = false
          }}
        />
      {:catch}
        <li role="presentation"><Unloaded /></li>
      {/await}
    {/if}
    {#if rows.length}
      {#if active.length}
        <ChatWindow bind:this={upper} heads={active} role="group" row={chatRow} />
      {/if}
      {#if shownArchived.length}
        <li class="group archived" role="presentation">Archived</li>
        <ChatWindow bind:this={lower} heads={shownArchived} role="group" row={archivedRow} />
      {/if}
      {#if shownEarlier.length}
        <li class="group archived" role="presentation">Earlier chats</li>
        <ChatWindow bind:this={oldest} heads={shownEarlier} role="group" row={earlierRow} />
      {/if}
    {:else}
      <li class="empty" role="presentation">
        {chat.listQuery ? 'No matches' : 'No chats yet'}
      </li>
    {/if}
    {#if archived.length && !archivedShown}
      <li role="presentation">
        <button class="orden-row is-short shown-archived" onclick={() => (archivedShown = true)}>
          <span class="orden-row-label">Archived</span>
          <span class="orden-row-meta">{archived.length}</span>
        </button>
      </li>
    {/if}
    {#if before.length && !earlierShown}
      <li role="presentation">
        <button class="orden-row is-short shown-archived" onclick={() => (earlierShown = true)}>
          <span class="orden-row-label">Earlier chats</span>
          <span class="orden-row-meta">{before.length}</span>
        </button>
      </li>
    {/if}
  </ul>
</div>

<style>
  .threads {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .top {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0 var(--space-1) var(--space-2);
  }
  .new {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: var(--row-height);
    padding: 0 var(--row-pad);
    border: 0;
    border-radius: var(--radius-row);
    background: none;
    color: var(--text);
    font-family: var(--font-ui);
    font-size: var(--text-row);
    text-align: start;
    cursor: default;
    transition: background var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .new:hover {
      background: var(--surface-hover);
    }
  }
  .new svg {
    flex: none;
    width: var(--icon-md);
    height: var(--icon-md);
    fill: none;
    stroke: currentColor;
    stroke-width: 1.3;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .find {
    margin-top: 2px;
  }
  .list {
    flex: 1;
    min-height: 0;
    margin: 0;
    padding: 0 var(--space-1) var(--space-2);
    overflow-y: auto;
    list-style: none;
  }
  .shown-archived .orden-row-label {
    color: var(--muted);
  }
  .group,
  .empty {
    padding: var(--space-3) var(--row-pad) var(--space-1);
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
  }
  .group:first-child {
    padding-top: var(--space-1);
  }
</style>
