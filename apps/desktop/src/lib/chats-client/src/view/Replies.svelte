<script lang="ts">
  import { may, type Message } from '@orden/chats'
  import { onMount } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { dur, fly, localNumber } from '../../../platform/src/api'
  import { closeOnBack, longPress, menu, viewport } from '../../../ui-kit/src/api'
  import { PhoneHeader } from '../../../phone-kit/src/api'
  import type { Shown } from '../shapes'
  import type { ChatPage } from './chat.svelte'
  import Composer from './Composer.svelte'
  import { Glyph } from '../../../chat-kit/src/api'
  import { forward } from './forward'
  import { messageMenu } from './message-menu'
  import MessageRow from './MessageRow.svelte'
  import MessageSheet from './MessageSheet.svelte'
  import { type Item, rowsOf } from './rows'
  import { atBottom, ownSent } from './scroll'
  import { dayOf } from './when'

  const {
    page,
    parent,
    space,
    path,
    width,
    pushed = false,
    onclose,
    onpicker,
    onfiles,
  }: {
    page: ChatPage
    parent: string
    space: string | null
    path: string | null
    width: number
    pushed?: boolean
    onclose: () => void
    onpicker: (from: HTMLElement, insert: (emoji: string) => void) => void
    onfiles: (message: Message, index: number) => void
  } = $props()
  let scroller = $state<HTMLElement>()
  let composer = $state<{ focus: () => void }>()
  const replies = page.view.replies(parent)
  onMount(() => {
    if (!pushed || !page.messages.find((one) => one.id === parent)?.replies) composer?.focus()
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
    queueMicrotask(() => following && scroller?.scrollTo({ top: scroller.scrollHeight }))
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
  const flashing = $derived(items.find((one) => one.key === page.flashed)?.key)
  $effect(() => {
    const row = flashing ? rowOf(flashing) : null
    if (!row || !scroller) return
    const above = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    scroller.scrollTop += above - (scroller.clientHeight - row.offsetHeight) / 2
    following = atBottom(scroller)
  })
  const canPost = $derived(may(page.view.role, 'post', page.view.meta.posting))
  $effect(() => closeOnBack(!pushed, onclose))
  let held = $state.raw<Message | null>(null)
  const rowsFor = (message: Message) =>
    messageMenu(
      page,
      message,
      page.view.role,
      {
        reply: () => composer?.focus(),
        quote: () => composer?.focus(),
        edit: () => (page.editing = { id: message.id, replies: true }),
        forward: () => void forward(page, message),
      },
      viewport.touch,
    )
  function showMenu(event: MouseEvent, message: Message) {
    if (viewport.touch) {
      event.preventDefault()
      if (!message.deleted) held = message
      return
    }
    menu.show(event, rowsFor(message))
  }
  const rowOf = (id: string) => scroller?.querySelector<HTMLElement>(`[data-message="${id}"]`) ?? null
  function longPressed(event: MouseEvent) {
    const id = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-message]') : null
    const message = [replies.parent, ...replies.messages].find((one) => one?.id === id?.dataset.message)
    if (message) showMenu(event, message)
  }
  function moreReactions() {
    const message = held
    held = null
    const from = message && rowOf(message.id)
    if (message && from) onpicker(from, (emoji) => page.react(message, emoji))
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside
  class="replies"
  class:pushed
  aria-label="Replies"
  transition:fly={{ x: pushed ? 0 : 24, duration: dur(pushed ? 0 : 190), easing: cubicOut }}
  onkeydown={(event) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault()
      onclose()
    }
  }}
>
  {#if pushed}
    <PhoneHeader title="Replies" detail={page.entry?.name ?? ''} onback={onclose} />
  {:else}
    <header class="top">
      <Glyph name="replies" />
      <span class="title">Replies</span>
      <span class="count">{localNumber(replies.messages.length)}</span>
      <button type="button" class="orden-glyph" aria-label="Close" onclick={onclose}><Glyph name="close" /></button>
    </header>
  {/if}
  <div
    class="list orden-scrolls"
    bind:this={scroller}
    use:longPress={(event) => viewport.touch && longPressed(event)}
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
        flashed={page.flashed === message.id}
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

<MessageSheet
  {page}
  message={held}
  rows={held ? rowsFor(held) : []}
  canReact={canPost}
  onmore={moreReactions}
  onclose={() => (held = null)}
/>

<style>
  .replies {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border-inline-start: 1px solid var(--line);
    background: var(--surface);
  }
  .replies.pushed {
    border: none;
    background: var(--bg);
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
