<script lang="ts">
  import { sought } from '@orden/markdown/words'
  import Archive from 'lucide/dist/esm/icons/archive.mjs'
  import ArchiveRestore from 'lucide/dist/esm/icons/archive-restore.mjs'
  import Pencil from 'lucide/dist/esm/icons/pencil.mjs'
  import Pin from 'lucide/dist/esm/icons/pin.mjs'
  import PinOff from 'lucide/dist/esm/icons/pin-off.mjs'
  import Trash2 from 'lucide/dist/esm/icons/trash-2.mjs'
  import { deletesTyped } from './typed-delete'
  import { untrack } from 'svelte'
  import { SvelteSet } from 'svelte/reactivity'
  import { agentMarks } from '../../workspace/src/api'
  import { Lit } from '../../ui-controls/src/api'
  import { menu, scrollbar, Unloaded } from '../../ui-kit/src/api'
  import { fly } from '../../platform/src/api'
  import type { Place } from '../../windows/src/api'
  import { shortcuts } from '../../shortcuts/src/api'
  import { agentRows } from '../../surfaces/src/api'
  import { ordered, stateOf, type ThreadHead } from '../../ai-providers/src/api'
  import { chat, openCodeSessions } from './chat-parts'
  import { opencodeOn } from '../../gates/src/api'
  import ChatRow from './ChatRow.svelte'
  import ChatWindow from './ChatWindow.svelte'
  import Mark from './Mark.svelte'
  import { rise } from './motion'
  import { NEW } from './paths'

  const { rail = false, quiet = false }: { rail?: boolean; quiet?: boolean } = $props()
  let field = $state<HTMLInputElement>()
  function matches(one: ThreadHead, words: string[]): boolean {
    const text = sought(`${one.title} ${one.words} ${one.model}`)
    return words.every((word) => text.includes(word))
  }
  const opened = new SvelteSet<string>()
  const stateIn = (one: ThreadHead) => chat.states.get(one.id) ?? stateOf(one)
  const found = $derived.by(() => {
    const words = sought(chat.listQuery).split(/\s+/).filter(Boolean)
    return chat.heads.filter((one) => matches(one, words))
  })
  const openCode = $derived(opencodeOn())
  const latest = (a: ThreadHead, b: ThreadHead) => b.updated - a.updated
  const before = $derived(openCode ? found.filter((one) => openCodeSessions.earlier(one)).sort(latest) : [])
  const current = $derived(openCode ? found.filter((one) => !openCodeSessions.earlier(one)) : found)
  const archived = $derived(current.filter((one) => stateIn(one) === 'archived').sort(latest))
  const active = $derived(ordered(current, chat.states, chat.unread))
  const sections = $derived.by(() => {
    let next = 0
    const listed = [
      { name: '', heads: active },
      { name: 'Archived', heads: archived },
      { name: 'Earlier chats', heads: before },
    ].filter((one) => one.heads.length)
    return listed.map((one) => {
      const shown = !one.name || opened.has(one.name)
      const from = next
      if (shown) next += one.heads.length
      return { ...one, shown, from }
    })
  })
  const rows = $derived(sections.flatMap((one) => (one.shown ? one.heads : [])))
  const lit = new Lit(
    () => rows,
    (one) => one.id,
  )
  type List = { reach: (index: number) => void } | undefined
  const lists: Record<string, List> = {}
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
    const one = lit.row
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      lit.step(event.key)
      for (const one of sections) if (one.shown) lists[one.name]?.reach(lit.at - one.from)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const chosen = lit.chosen ? one : rows[0]
      if (chosen) void chat.openThread(chosen.id)
    } else if (event.key === 'Delete' && one && !deletesTyped(event.currentTarget as HTMLInputElement)) {
      event.preventDefault()
      void lit.past(() => (event.shiftKey ? chat.remove(one.id) : toggleArchived(one)))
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
    lit={index === lit.at}
    role="option"
    onpoint={() => lit.set(index)}
    onopen={() => void chat.openThread(one.id)}
    onpin={() => void chat.pin(one.id, !one.pinned)}
    onarchive={() => toggleArchived(one)}
    onmenu={(event: MouseEvent) => rowMenu(event, one)}
  />
{/snippet}

<div class="threads" in:fly={rise(rail ? 0 : -6)}>
  <div class="top">
    {#if rail}
      <button
        class="new"
        aria-label="New chat"
        {@attach shortcuts.tip('New chat', 'ai.new')}
        onclick={() => chat.newThread()}
      >
        <Mark path={NEW} size="var(--icon-md)" />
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
        oninput={() => lit.set(0)}
      />
    </div>
  </div>
  <ul class="list" role="listbox" use:scrollbar onpointerleave={() => lit.set(-1)}>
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
    {#each sections.filter((one) => one.shown) as one (one.name)}
      {#if one.name}<li class="group" role="presentation">{one.name}</li>{/if}
      <ChatWindow
        bind:this={() => lists[one.name], (list: List) => (lists[one.name] = list)}
        heads={one.heads}
        from={one.from}
        role="group"
        row={chatRow}
      />
    {:else}
      <li class="empty" role="presentation">
        {chat.listQuery ? 'No matches' : 'No chats yet'}
      </li>
    {/each}
    {#each sections.filter((one) => !one.shown) as one (one.name)}
      <li role="presentation">
        <button class="orden-row is-short shown-archived" onclick={() => opened.add(one.name)}>
          <span class="orden-row-label">{one.name}</span>
          <span class="orden-row-meta">{one.heads.length}</span>
        </button>
      </li>
    {/each}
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
    font-size: var(--text-row);
    text-align: start;
    transition: background var(--dur-fast) var(--ease-out);
  }
  @media (hover: hover) {
    .new:hover {
      background: var(--surface-hover);
    }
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
    font-size: var(--text-xs);
  }
  .group:first-child {
    padding-top: var(--space-1);
  }
</style>
