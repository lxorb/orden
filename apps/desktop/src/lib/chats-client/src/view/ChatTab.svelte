<script lang="ts">
  import { chatOf, type Message } from '@orden/chats'
  import { onDestroy, untrack } from 'svelte'
  import { carriesFiles, dropOver, filesCarried, held, isTreeDrag, Unloaded, viewport } from '../../../ui-kit/src/api'
  import { EmojiPicker } from '../../../emoji/src/api'
  import { PushStack } from '../../../phone-kit/src/api'
  import { samePath } from '../../../platform/src/api'
  import type { Tab } from '../../../documents/src/api'
  import { host } from './host'
  import { ChatPage } from './chat.svelte'
  import ChatHead from './ChatHead.svelte'
  import Composer from './Composer.svelte'
  import { Float, Glyph } from '../../../chat-kit/src/api'
  import Lightbox from './Lightbox.svelte'
  import MembersPanel from './MembersPanel.svelte'
  import PhoneChatHead from './PhoneChatHead.svelte'
  import { membersOpen } from './members-open.svelte'
  import { isPicture, isVideo } from './media'
  import { onScreen } from '../on-screen'
  import { chatsView } from './chats-view.svelte'
  import { chatName } from './open'
  import PollSheet from './PollSheet.svelte'
  import Replies from './Replies.svelte'
  import { store } from './source.svelte'
  import Timeline from './Timeline.svelte'
  import Told from './Told.svelte'
  import { boxOf } from './tips.svelte'

  const {
    tab = null,
    chat = null,
    message = null,
    framed = false,
  }: { tab?: Tab | null; chat?: string | null; message?: { readonly id: string } | null; framed?: boolean } = $props()
  const path = $derived(tab?.path ?? null)
  const NARROWEST_BESIDE = 640
  let page = $state<ChatPage | null>(null)
  let missing = $state(false)
  let width = $state(0)
  let timeline = $state<{
    toNew: () => void
    toBottom: () => Promise<void>
    focusRows: () => void
  }>()
  let composer = $state<{
    focus: () => void
    addFiles: (files: readonly File[]) => void
    addNotes: (paths: readonly string[]) => void
    insert: (words: string) => void
  }>()
  let dropping = $state(false)
  const scheduleSheet = held(() => import('./ScheduleSheet.svelte'))
  const space = $derived(page?.entry?.space ?? null)
  const lentName = $derived(tab?.note.shared ? chatName(tab.note.name) : null)
  const phone = $derived(viewport.device === 'phone')
  const narrow = $derived(phone || (width > 0 && width < NARROWEST_BESIDE))
  const stacked = $derived(framed && narrow)
  const membersShown = $derived(
    !!page && (narrow ? page.membersOver && page.replying === null : membersOpen.shown(page.id)),
  )
  const MEMBERS = 'members'
  const deeper = $derived(stacked ? (page?.replying ?? (membersShown ? MEMBERS : null)) : null)
  function shallower() {
    if (page?.replying) page.reply(null)
    else if (page) page.membersOver = false
  }
  function toggleMembers() {
    if (!page) return
    if (narrow) page.membersOver = !page.membersOver
    else membersOpen.toggle(page.id)
  }
  $effect(() => {
    const at = path
    const lent = tab ? (chatOf(tab.note.text)?.chat ?? null) : chat
    if (!store().ready) page = null
    if ((!at && !lent) || !store().ready) return
    let over = false
    untrack(() => {
      void (at ? store().chatAt(at) : Promise.resolve(lent)).then((id) => {
        if (over) return
        missing = !id
        if (!id || page?.id === id) return
        page?.close()
        page = new ChatPage(id, () => narrow)
      })
    })
    return () => (over = true)
  })
  $effect(() => {
    const { jump } = chatsView
    if (!page?.ready || !jump || !path || !samePath(jump.path, path)) return
    chatsView.jump = null
    untrack(() => void page?.jump(jump.message))
  })
  const drawn = $derived(page?.ready ? page : null)
  $effect(() => {
    const [on, to] = [drawn, message]
    if (on && to) untrack(() => void on.jump(to.id))
  })
  const uncovered = $derived(page?.covered ? null : page?.id)
  $effect(() => (uncovered ? onScreen(uncovered) : undefined))
  $effect(() => {
    const open = page
    return open?.drafts.offers((offer) => {
      if (open.id === offer.chat && offer.parent) open.reply(offer.parent)
    })
  })
  let wasEditing = false
  $effect(() => {
    const now = !!page?.editing
    if (wasEditing && !now) untrack(() => composer?.focus())
    wasEditing = now
  })
  onDestroy(() => page?.close())
  function pickFor(open: ChatPage, from: HTMLElement, pick: (emoji: string) => void) {
    open.picking = { at: boxOf(from), pick }
  }
  function openFiles(open: ChatPage, message: Message, start: number) {
    open.looking = { files: message.files.filter((one) => isPicture(one) || isVideo(one)), start }
  }
  function onKey(event: KeyboardEvent) {
    if (!page) return
    if (host().pressed('chat.jump-new', event)) {
      event.preventDefault()
      event.stopPropagation()
      timeline?.toNew()
    } else if (host().pressed('chat.search', event)) {
      event.preventDefault()
      event.stopPropagation()
      page.search()
    } else if (host().pressed('chat.members', event)) {
      event.preventDefault()
      event.stopPropagation()
      toggleMembers()
    }
  }
  function dragging(event: DragEvent) {
    if (!carriesFiles(event.dataTransfer) && !isTreeDrag(event.dataTransfer)) return
    event.preventDefault()
    dropping = true
  }
  function dropped(event: DragEvent) {
    dropping = false
    const { notes, address } = host().carried(event.dataTransfer)
    if (notes.length) {
      event.preventDefault()
      composer?.addNotes(notes)
      return
    }
    if (address) {
      event.preventDefault()
      composer?.insert(`${address} `)
      return
    }
    const reading = filesCarried(event.dataTransfer)
    if (!reading) return
    event.preventDefault()
    void reading.then((read) => {
      if (read.length) composer?.addFiles(read)
    })
  }
</script>

{#snippet replies(open: ChatPage, parent: string)}
  {#key parent}
    <Replies
      page={open}
      {parent}
      {space}
      {path}
      width={narrow ? width : Math.min(420, Math.max(320, width * 0.36))}
      pushed={stacked}
      onclose={() => {
        open.reply(null)
        if (!stacked) composer?.focus()
      }}
      onpicker={(from: HTMLElement, insert: (emoji: string) => void) => pickFor(open, from, insert)}
      onfiles={(message: Message, index: number) => openFiles(open, message, index)}
    />
  {/key}
{/snippet}
{#snippet members(open: ChatPage)}
  <MembersPanel
    page={open}
    {space}
    sheet={narrow && !stacked}
    pushed={stacked}
    onmention={(words: string) => {
      if (stacked) open.membersOver = false
      composer?.insert(words)
    }}
    onclose={() => {
      if (narrow) open.membersOver = false
      else membersOpen.set(open.id, false)
      if (!stacked) composer?.focus()
    }}
  />
{/snippet}
{#snippet room(open: ChatPage)}
  <div class="main" data-room class:framed class:hidden={narrow && !stacked && open.replying !== null}>
    {#if framed}
      <PhoneChatHead page={open} {space} membersOn={membersShown} onmembers={toggleMembers} />
    {:else}
      <ChatHead page={open} {space} named={lentName} membersOn={membersShown} onmembers={toggleMembers} />
    {/if}
    {#if open.ready}
      <Timeline
        bind:this={timeline}
        page={open}
        {space}
        onreply={(message: Message) => open.reply(message.id)}
        onquote={(message: Message) => {
          open.doing = { t: 'quote', message }
          composer?.focus()
        }}
        onedit={(message: Message) => (open.doing = { t: 'edit', id: message.id, replies: false })}
        onpicker={(message: Message, from: HTMLElement) => pickFor(open, from, (emoji) => open.react(message, emoji))}
        onfiles={(message: Message, index: number) => openFiles(open, message, index)}
        oncompose={() => composer?.focus()}
      />
    {:else}
      <div class="waiting" aria-busy="true" aria-label="Loading">
        {#each [0.62, 0.38, 0.8, 0.5, 0.7] as wide, at (at)}
          <div class="ghost" style:--wide={wide}>
            <span class="ghost-face"></span>
            <span class="ghost-lines"><i></i><i></i></span>
          </div>
        {/each}
      </div>
    {/if}
    {#if open.view.role !== 'read'}
      <Composer
        bind:this={composer}
        page={open}
        {space}
        {path}
        onrows={() => timeline?.focusRows()}
        onescape={() => void timeline?.toBottom()}
        onpicker={(from: HTMLElement, insert: (emoji: string) => void) => pickFor(open, from, insert)}
      />
    {/if}
  </div>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="chat-tab"
  class:narrow
  class:dropping
  data-chat-drop={tab?.id ?? chat}
  bind:clientWidth={width}
  onkeydowncapture={onKey}
  use:dropOver={dragging}
  ondragleave={(event) => {
    if (event.currentTarget === event.target) dropping = false
  }}
  ondrop={dropped}
>
  {#each page ? [page] : [] as open (open)}
    {#if stacked}
      <PushStack shown={deeper} onback={shallower} name="deeper">
        {#snippet under()}{@render room(open)}{/snippet}
        {#snippet over(at: string)}
          {#if at === MEMBERS}{@render members(open)}{:else}{@render replies(open, at)}{/if}
        {/snippet}
      </PushStack>
    {:else}
      {@render room(open)}
      {#if open.replying}{@render replies(open, open.replying)}{/if}
      {#if membersShown}{@render members(open)}{/if}
    {/if}
  {/each}
  {#if !page && missing}
    <p class="missing"><Glyph name="hash" /></p>
  {/if}
</div>

{#each page ? [page] : [] as open (open)}
  <Float at={open.picking?.at ?? null} end label="Emoji" onclose={() => (open.picking = null)}>
    <EmojiPicker
      onpick={(emoji: string) => {
        open.picking?.pick(emoji)
        open.picking = null
      }}
    />
  </Float>
  <Told chat={open.id} />
  {#if open.looking}
    <Lightbox
      chat={open.id}
      files={open.looking.files}
      start={open.looking.start}
      onclose={() => (open.looking = null)}
    />
  {/if}
  {#if open.polling}
    <PollSheet page={open} />
  {/if}
  {#if open.timing}
    {#await scheduleSheet() then ScheduleSheet}
      <ScheduleSheet
        at={open.timing.at}
        onpick={(at: number) => {
          open.timing?.pick(at)
          open.timing = null
        }}
        onclose={() => (open.timing = null)}
      />
    {:catch}
      <Unloaded />
    {/await}
  {/if}
{/each}

<style>
  .chat-tab {
    position: relative;
    display: flex;
    width: 100%;
    height: 100%;
    min-height: 0;
    background: var(--page-ground, var(--bg));
    transition: box-shadow var(--dur-fast) var(--ease-out);
  }
  .chat-tab.dropping {
    box-shadow: inset 0 0 0 2px var(--accent);
  }
  .main {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    padding-bottom: var(--inset-bottom);
  }
  .main.framed {
    padding-bottom: 0;
  }
  .main.hidden {
    position: absolute;
    inset: 0;
    visibility: hidden;
  }
  .chat-tab :global(aside.replies) {
    flex: none;
    width: min(420px, max(320px, 36%));
  }
  .chat-tab.narrow :global(aside.replies),
  :global([data-touch]) .chat-tab :global(aside.replies) {
    flex: 1;
    width: auto;
    border: none;
  }
  .waiting {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: var(--space-4);
    padding: var(--space-4) var(--space-4) var(--space-5) var(--space-3);
    overflow: hidden;
    animation: ghost-in var(--dur-base) var(--ease-out) 160ms both;
  }
  .ghost {
    display: flex;
    gap: var(--space-3);
  }
  .ghost-face {
    flex: none;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    background: var(--surface-2);
  }
  .ghost-lines {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--space-2);
    max-width: 560px;
    padding-top: 4px;
  }
  .ghost-lines i {
    height: 10px;
    border-radius: 99px;
    background: var(--surface-2);
    animation: ghost 1.4s var(--ease-in-out) infinite;
  }
  .ghost-lines i:first-child {
    width: 22%;
  }
  .ghost-lines i:last-child {
    width: calc(var(--wide) * 100%);
  }
  @keyframes ghost {
    50% {
      opacity: 0.5;
    }
  }
  @keyframes ghost-in {
    from {
      opacity: 0;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .ghost-lines i {
      animation: none;
    }
  }
  .missing {
    --glyph-size: 32px;
    margin: auto;
    color: var(--muted);
    opacity: 0.4;
  }
</style>
