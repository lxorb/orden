<script lang="ts">
  import type { Message } from '@orden/chats'
  import { onMount, untrack } from 'svelte'
  import { cubicOut } from 'svelte/easing'
  import { dayOf, dur, fly, localNumber } from '../../../platform/src/api'
  import { BackLayer } from '../../../ui-kit/src/api'
  import { PhoneHeader } from '../../../phone-kit/src/api'
  import type { Shown } from '../shapes'
  import type { ChatPage } from './chat.svelte'
  import Composer from './Composer.svelte'
  import { Glyph } from '../../../chat-kit/src/api'
  import type { Sheet } from './message-menu'
  import MessageRow from './MessageRow.svelte'
  import MessageSheet from './MessageSheet.svelte'
  import { rowsOf } from './rows'
  import { atBottom } from './scroll'

  const {
    page,
    parent,
    width,
    pushed = false,
    inert,
    onclose,
  }: {
    page: ChatPage
    parent: string
    width: number
    pushed?: boolean
    inert: boolean
    onclose: () => void
  } = $props()
  let scroller = $state<HTMLElement>()
  let sheet = $state<Sheet>()
  const point = (event: PointerEvent) => sheet?.point(event)
  const acting = $derived(sheet?.acting())
  let composer = $state<{ focus: () => void }>()
  const replies = untrack(() => page.view.replies(parent))
  onMount(() => {
    page.repliesAtEnd = true
    if (!pushed || !page.messages.find((one) => one.id === parent)?.replies) composer?.focus()
    return () => replies.close()
  })
  $effect(() => {
    if (!items.length || !page.repliesAtEnd) return
    queueMicrotask(() => page.repliesAtEnd && scroller?.scrollTo({ top: scroller.scrollHeight }))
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
    const row = flashing ? scroller?.querySelector<HTMLElement>(`[data-message="${flashing}"]`) : null
    if (!row || !scroller) return
    const above = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    scroller.scrollTop += above - (scroller.clientHeight - row.offsetHeight) / 2
    page.repliesAtEnd = atBottom(scroller)
  })
</script>

<BackLayer open={!pushed} onback={onclose} />
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<aside
  class="replies"
  class:pushed
  aria-label="Replies"
  {inert}
  transition:fly={{ x: pushed ? 0 : 24, duration: dur(pushed ? 0 : 190), easing: cubicOut }}
  onkeydown={(event) => {
    if (event.key === 'Escape' && !event.defaultPrevented) {
      event.preventDefault()
      onclose()
    }
  }}
>
  {#if pushed}
    <PhoneHeader title="Replies" detail={page.entry?.name ?? ''} />
  {:else}
    <header class="top orden-tab-head">
      <Glyph name="replies" />
      <span class="title">Replies</span>
      <span class="count">{localNumber(replies.messages.length)}</span>
      <button type="button" class="orden-glyph" aria-label="Close" onclick={onclose}><Glyph name="close" /></button>
    </header>
  {/if}
  <div
    class="list orden-scrolls"
    role="log"
    bind:this={scroller}
    onpointerover={point}
    onpointerleave={point}
    onscroll={() => {
      if (scroller) page.repliesAtEnd = atBottom(scroller)
    }}
  >
    {#snippet row(message: Shown, head: boolean, pending: boolean, arrivedAfter: number)}
      <MessageRow
        {message}
        {head}
        {pending}
        {page}
        column={width - 96}
        {arrivedAfter}
        inReplies
        {acting}
        onmenu={(event: MouseEvent, message: Message) => sheet?.show(event, message)}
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
  {#if page.canPost}
    <Composer bind:this={composer} {page} {parent} onescape={onclose} />
  {/if}
</aside>

<MessageSheet bind:this={sheet} {page} answer={() => composer?.focus()} />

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
    height: max(44px, var(--header-height));
    --head-start: var(--space-4);
    --head-end: var(--space-2);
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
