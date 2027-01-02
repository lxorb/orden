<script lang="ts" module>
  let opening = $state.raw<{ host: string } | null>(null)
</script>

<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { carriesFiles, dropOver, filesCarried, isTreeDrag, Room, sideShown, Unloaded } from '../../ui-kit/src/api'
  import { SideList } from '../../ui-controls/src/api'
  import { hearAgain, shortcuts } from '../../shortcuts/src/api'
  import { ai } from '../../ai-providers/src/api'
  import { agentMarks, type Tab, workspace } from '../../workspace/src/api'
  import { agentSession } from '../../surfaces/src/api'
  import { chat, side, railOpen, crateAnswers } from './chat-parts'
  import { answerByKeys } from './review/asked-keys'
  import { rememberRail } from './chat-parts'
  import { hasChatMenu, showChatMenu } from './chat-menu'
  import Composer from './Composer.svelte'
  import Conversation from './Conversation.svelte'
  import QuickQuestion from './QuickQuestion.svelte'
  import { dropRows } from './drop'
  import { setHost } from './host'
  import Mark from './Mark.svelte'
  import { BACK, CARET, NEW } from './paths'
  import Threads from './Threads.svelte'
  import AiTrouble from './AiTrouble.svelte'

  const { wide = false, tab }: { wide?: boolean; tab?: Tab } = $props()
  const host = untrack(() => tab?.id ?? (wide ? 'tab' : 'side'))
  setHost(host)
  const turning = $derived(opening?.host === host)
  const bound = $derived(!tab || (tab.address ?? null) === (chat.head?.kept ? chat.head.id : null))
  const shown = $derived(!turning && (bound || chat.host === host))
  const front = $derived(
    !!tab && workspace.panes.focusedId === tab.paneId && workspace.panes.at(tab.paneId)?.activeTabId === tab.id,
  )
  $effect(() => {
    if (front) untrack(claim)
  })
  $effect(() => {
    const head = chat.head
    if (!tab || turning || chat.host !== host) return
    const id = head?.kept ? head.id : undefined
    const name = head?.kept ? head.title || 'Untitled' : 'New chat'
    if (tab.address === id && tab.name === name) return
    untrack(() => {
      tab.address = id
      tab.name = name
      workspace.persist()
    })
  })
  let root = $state<HTMLElement>()
  let conversation = $state<HTMLElement>()
  let composer = $state<{ addFiles: (files: readonly File[]) => void; focus: () => void }>()
  let railed = $state(railOpen())
  let railOver = $state(false)
  const room = new Room()
  const rail = $derived(sideShown(room.width, { kept: railed, over: railOver }))
  const covered = $derived(wide && rail.shown && rail.beside === null)
  $effect(() => {
    if (rail.beside !== null) railOver = false
  })
  const ready = $derived(ai.providerFor('ask') !== null)
  const head = $derived(chat.head)
  const listing = $derived(chat.listing && !wide)
  const empty = $derived(!chat.turns.length && !chat.busy && !chat.pending[head?.id ?? ''])
  const session = $derived(listing ? null : agentMarks.open)
  $effect(() => {
    if (agentMarks.open !== null) untrack(() => (chat.listing = false))
  })
  const RAIL = 'M2.6 2.2h7.8a1 1 0 0 1 1 1v6.6a1 1 0 0 1-1 1H2.6a1 1 0 0 1-1-1V3.2a1 1 0 0 1 1-1zM5 2.2v8.6'
  function dropped(event: DragEvent) {
    dropRows(event)
    const into = composer
    if (event.defaultPrevented || !into) return
    const reading = filesCarried(event.dataTransfer)
    if (!reading) return
    event.preventDefault()
    void reading.then((files) => into.addFiles(files))
  }
  function showRail(on: boolean) {
    if (rail.beside !== null) return rememberRail((railed = on))
    railOver = on
    chat.listQuery = ''
  }
  function answerKeys(event: KeyboardEvent) {
    const view = event.target instanceof Element ? event.target.closest('[data-chat-view]') : null
    if (view && view === conversation) answerByKeys(event, chat.head?.id, (id, allow) => crateAnswers.answer(id, allow))
  }
  function claim() {
    if (chat.host !== host) {
      chat.popover = null
      chat.host = host
    }
    if (!tab || turning) return
    const want = tab.address
    const here = bound && !opening
    if (!here && !want) {
      opening = null
      chat.newThread()
    }
    if (here || !want) {
      chat.listing = true
      return
    }
    const mine = { host }
    const from = tab
    opening = mine
    void chat.openThread(want, false).finally(() => {
      if (opening !== mine) return
      opening = null
      const gone = !chat.threadOf(want)
      if (gone) from.address = undefined
      if (chat.host !== host) return
      if (gone) chat.newThread()
      chat.listing = true
    })
  }
  onMount(() => {
    if (!tab) chat.host = host
    const unheard = hearAgain(() => {
      const at = document.activeElement
      const box = root
      if (!box?.contains(at) || listing || at?.tagName !== 'TEXTAREA') return false
      if (!wide) chat.showThreads()
      else {
        showRail(true)
        requestAnimationFrame(() => box.querySelector<HTMLElement>('.shelf input')?.focus())
      }
      return true
    })
    const body = root?.closest('[data-panel]')
    if (body && body === document.activeElement) {
      root?.querySelector<HTMLElement>(ready ? 'textarea' : '.empty-text button')?.focus()
    }
    return () => {
      unheard()
      if (chat.host === host && !front) chat.host = 'side'
    }
  })
</script>

{#snippet glyph(key: string | null, label: string, run: () => void, path: string, pressed?: boolean)}
  <button
    class="orden-glyph"
    {@attach shortcuts.tip(label, key)}
    aria-label={label}
    aria-pressed={pressed}
    onclick={run}
  >
    <svg viewBox="0 0 13 13" aria-hidden="true"><path d={path} /></svg>
  </button>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="ask"
  class:wide
  class:is-empty={empty && !listing && session === null}
  bind:this={root}
  bind:clientWidth={room.width}
  onfocusin={claim}
  onpointerdown={claim}
  onkeydowncapture={answerKeys}
  data-chat-drop={chat.head?.id ?? ''}
  use:dropOver={(event) => {
    if (isTreeDrag(event.dataTransfer) || (composer && carriesFiles(event.dataTransfer))) event.preventDefault()
  }}
  ondrop={dropped}
>
  {#if wide && room.width}
    {#if rail.shown}
      <SideList source="chat" beside={rail.beside} label="Chats" onclose={() => showRail(false)}>
        <div class="shelf"><Threads rail onpick={() => covered && showRail(false)} /></div>
      </SideList>
    {/if}
  {/if}
  <div class="main" inert={covered}>
    <svelte:boundary>
      {#if shown && (wide || (head?.kept && !listing && session === null))}
        <header class="top orden-tab-head">
          {#if wide}
            {@render glyph('Chats', 'Chats', () => showRail(!rail.shown), RAIL, rail.shown)}
          {/if}
          {#if !wide && head?.kept && !listing}
            {@render glyph('Back', 'Back', () => chat.newThread(), BACK)}
          {/if}
          {#if head?.kept && !listing && session === null}
            <button
              class="orden-glyph is-worded title"
              {@attach hasChatMenu(() => head.id)}
              onclick={(event) => showChatMenu(event, head.id)}
              aria-haspopup="menu"
            >
              <span class="orden-one-line">{head.title || 'Untitled'}</span>
              <Mark path={CARET} />
            </button>
          {/if}
          <span class="gap"></span>
          {#if wide && (covered || !rail.shown)}
            {@render glyph('ai.new', 'New chat', () => chat.newThread(), NEW)}
          {/if}
        </header>
      {/if}
      {#if !shown}
        {#if !turning}
          <button class="orden-press elsewhere" onclick={claim}>
            <span>{tab?.name ?? 'Untitled'}</span>
            <span class="hint">Click to continue this chat here</span>
          </button>
        {/if}
      {:else if listing}
        <Threads quiet={chat.host !== host} />
      {:else if session !== null}
        {#if !wide}
          <header class="top orden-tab-head">
            {@render glyph('Back', 'Back', () => chat.showThreads(), BACK)}
          </header>
        {/if}
        {#await agentSession() then AgentSession}
          {#key session}
            <AgentSession agent={session} />
          {/key}
        {:catch}
          <Unloaded />
        {/await}
      {:else}
        <div class="conversation" data-chat-view bind:this={conversation}>
          <Conversation {ready} />
          {#if ready && side.of !== null && side.of === head?.id && chat.host === host}
            <QuickQuestion quick={side} docked={{ focus: () => composer?.focus() }} />
          {/if}
          {#if ready}
            <Composer bind:this={composer} focused={!tab || front} />
          {/if}
        </div>
      {/if}
      {#snippet failed(_error, reset)}
        <AiTrouble onretry={reset} />
      {/snippet}
    </svelte:boundary>
  </div>
</div>

<style>
  .ask {
    --ground: var(--side-bar-bg-color);
    flex: 1;
    min-height: 0;
    min-width: 0;
    display: flex;
  }
  .ask.wide {
    --column: 48rem;
    --ground: var(--bg);
    position: relative;
    overflow: clip;
    height: 100%;
    background: var(--page-ground, var(--bg));
  }
  .main {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .conversation {
    display: contents;
  }
  .elsewhere {
    margin: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    color: var(--text);
  }
  .elsewhere .hint {
    color: var(--muted);
    font-size: var(--text-sm);
  }
  .shelf {
    flex: 1;
    display: flex;
    min-height: 0;
    padding-top: var(--space-2);
  }
  .top {
    flex: none;
    display: flex;
    align-items: center;
    gap: var(--space-half);
    min-width: 0;
    --head-start: var(--space-1);
    --head-end: var(--space-1);
    padding-bottom: var(--space-1);
  }
  .ask.wide .top {
    --head-start: var(--space-2);
    --head-end: var(--space-2);
    padding-top: var(--space-2);
  }
  .gap {
    flex: 1;
  }
  .title {
    flex: 0 1 auto;
    gap: var(--space-half);
    min-width: 0;
    padding: 0 var(--space-2);
    border-radius: var(--radius-sm);
    color: var(--text-strong);
    font-size: var(--text-row);
    text-align: start;
  }
  .title span {
    min-width: 0;
  }
  .title > :global(svg) {
    color: var(--muted);
  }
</style>
