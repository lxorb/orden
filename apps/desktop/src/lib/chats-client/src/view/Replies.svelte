<script lang="ts">
  import { may, type Message } from '@orden/chats'
  import { onMount } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { dur, fly, localNumber } from '../../../platform/src/api'
  import { closeOnBack, menu } from '../../../ui-kit/src/api'
  import type { Shown } from '../shapes'
  import type { ChatPage } from './chat.svelte'
  import Composer from './Composer.svelte'
  import { Glyph } from '../../../chat-kit/src/api'
  import { forward } from './forward'
  import { messageMenu } from './message-menu'
  import MessageRow from './MessageRow.svelte'
  import { type Item, rowsOf } from './rows'
  import { atBottom, ownSent } from './scroll'
  import { dayOf } from './when'

  const {
    page,
    parent,
    space,
    path,
    width,
    onclose,
    onpicker,
    onfiles,
  }: {
    page: ChatPage
    parent: string
    space: string | null
    path: string | null
    width: number
    onclose: () => void
    onpicker: (from: HTMLElement, insert: (emoji: string) => void) => void
    onfiles: (message: Message, index: number) => void
  } = $props()
  let scroller = $state<HTMLElement>()
  let composer = $state<{ focus: () => void }>()
  const replies = page.view.replies(parent)
  onMount(() => {
    composer?.focus()
    return () => replies.close()
  })
  let following = true
  let shown: readonly Item[] = []
  $effect(() => {
    const now = items
    const follow = following || ownSent(shown, now, page.me) !== null
    shown = now
    if (!now.length || !follow) return
    following = true
    queueMicrotask(() => scroller?.scrollTo({ top: scroller.scrollHeight }))
  })
  const items = $derived(
    rowsOf({
      messages: replies.messages,
      outbox: replies.pending,
      me: page.me,
      readAtOpen: null,
      dayOf,
    }).filter((item) => item.kind === 'message'),
  )
  const canPost = $derived(may(page.view.role, 'post', page.view.meta.posting))
  $effect(() => closeOnBack(true, onclose))
  function showMenu(event: MouseEvent, message: Message) {
    menu.show(
      event,
      messageMenu(page, message, page.view.role, {
        reply: () => composer?.focus(),
        quote: () => composer?.focus(),
        edit: () => (page.editing = { id: message.id, replies: true }),
        forward: () => void forward(page, message),
      }),
    )
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside
  class="replies"
  aria-label="Replies"
  transition:fly={{ x: 24, duration: dur(190), easing: cubicOut }}
  onkeydown={(event) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault()
      onclose()
    }
  }}
>
  <header class="top">
    <Glyph name="replies" />
    <span class="title">Replies</span>
    <span class="count">{localNumber(replies.messages.length)}</span>
    <button type="button" class="orden-glyph" aria-label="Close" onclick={onclose}><Glyph name="close" /></button>
  </header>
  <div
    class="list orden-scrolls"
    bind:this={scroller}
    onscroll={() => {
      if (scroller) following = atBottom(scroller)
    }}
  >
    {#snippet row(message: Shown, head: boolean, pending: boolean, arrivedAfter: number)}
      <MessageRow
        {message}
        {head}
        {pending}
        {page}
        {space}
        column={width - 96}
        lit={false}
        flashed={false}
        {arrivedAfter}
        {canPost}
        inReplies
        onreply={() => composer?.focus()}
        onreact={(message: Message, from: HTMLElement) => onpicker(from, (emoji) => page.react(message, emoji))}
        onmenu={showMenu}
        {onfiles}
      />
    {/snippet}
    {#if replies.parent}
      {@render row(replies.parent, true, false, Number.MAX_SAFE_INTEGER)}
      <div class="rule" role="separator">
        <span>{localNumber(replies.messages.length)} {replies.messages.length === 1 ? 'reply' : 'replies'}</span>
      </div>
    {/if}
    {#each items as item (item.key)}
      {@render row(item.message, item.head, item.pending, 0)}
    {/each}
  </div>
  {#if canPost}
    <Composer bind:this={composer} {page} {space} {path} {parent} onescape={onclose} {onpicker} />
  {/if}
</aside>

<style>
  .replies {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border-inline-start: 1px solid var(--line);
    background: var(--surface);
  }
  .top {
    --glyph-size: 15px;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    flex: none;
    height: 44px;
    padding: 0 var(--space-2) 0 var(--space-4);
    border-bottom: 1px solid var(--line);
    color: var(--muted);
  }
  .title {
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  .count {
    flex: 1;
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding-bottom: var(--space-2);
  }
  .rule {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-4);
    color: var(--muted);
    font-size: var(--text-xs);
  }
  .rule::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--line);
  }
</style>
