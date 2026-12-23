<script lang="ts">
  import { may, type Message } from '@orden/chats'
  import { onMount, untrack } from 'svelte'
  import { dur, fade, localNumber, stillness } from '../../../platform/src/api'
  import { longPress, menu, viewport } from '../../../ui-kit/src/api'
  import type { ChatPage } from './chat.svelte'
  import { estimate, READABLE } from './estimate'
  import { Glyph } from '../../../chat-kit/src/api'
  import HoverBar from './HoverBar.svelte'
  import { forward } from './forward'
  import { messageMenu } from './message-menu'
  import MessageRow from './MessageRow.svelte'
  import MessageSheet from './MessageSheet.svelte'
  import { type Swiping, swipeReply } from './swipe'
  import type { Item } from './rows'
  import { atBottom, glides, ownSent, type Pin, staysStuck } from './scroll'
  import { dayLine } from './when'
  import { type Anchor, anchorAt, anchored, Heights } from './window'

  const {
    page,
    space,
    onreply,
    onquote,
    onedit,
    onpicker,
    onfiles,
    oncompose,
  }: {
    page: ChatPage
    space: string | null
    onreply: (message: Message) => void
    onquote: (message: Message) => void
    onedit: (message: Message) => void
    onpicker: (message: Message, from: HTMLElement) => void
    onfiles: (message: Message, index: number) => void
    oncompose: () => void
  } = $props()
  const OVERSCAN = 700
  const NEAR = 25
  let scroller = $state<HTMLElement>()
  let content = $state<HTMLElement>()
  let top = $state(0)
  let room = $state(0)
  let width = $state(0)
  let version = $state(0)
  let stuck = $state(true)
  const pin: Omit<Pin, 'stuck'> = { at: Number.POSITIVE_INFINITY, when: 0, felt: 0 }
  let lit = $state<string | null>(null)
  let gliding = false
  let glideEnds: ReturnType<typeof setTimeout> | undefined
  let shownItems: readonly Item[] = []
  let hovered = $state.raw<{ id: string; top: number } | null>(null)
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- measurements, read when a window is built
  const measured = new Map<string, number>()
  let anchor: Anchor | null = null
  let target: { key: string; where: 'line' | 'centre' } | null = null
  let arrivedAfter = $state(Number.MAX_SAFE_INTEGER)
  const role = $derived(page.view.role)
  const canPost = $derived(may(role, 'post', page.view.meta.posting))
  const column = $derived(Math.min(READABLE, Math.max(160, width - 96)))
  const layout = $derived.by(() => {
    const items = page.items
    const across = width
    return untrack(() => {
      const keys = items.map((item) => item.key)
      return {
        items,
        keys,
        heights: new Heights(items.map((item) => measured.get(item.key) ?? estimate(item, across))),
        index: new Map(keys.map((key, at) => [key, at])),
      }
    })
  })
  function windowAt(_measured: number, at: number, shown: number) {
    const { heights } = layout
    const { from, to } = heights.span(at, shown, OVERSCAN)
    return { from, to, above: heights.top(from), below: heights.total - heights.top(to) }
  }
  const span = $derived(windowAt(version, top, room))
  const observer = new ResizeObserver((entries) => {
    let changed = false
    for (const entry of entries) {
      const node = entry.target as HTMLElement
      const key = node.dataset.key
      if (key === undefined) continue
      const height = entry.borderBoxSize[0]?.blockSize ?? node.offsetHeight
      if (measured.get(key) === height) continue
      measured.set(key, height)
      const at = layout.index.get(key)
      if (at !== undefined && layout.heights.set(at, height) !== 0) changed = true
    }
    if (changed) version += 1
  })
  function measure(node: HTMLElement, key: string) {
    node.dataset.key = key
    observer.observe(node)
    return {
      update(next: string) {
        node.dataset.key = next
      },
      destroy() {
        observer.unobserve(node)
      },
    }
  }
  onMount(() => () => {
    observer.disconnect()
    clearTimeout(glideEnds)
  })
  function settle() {
    const box = scroller
    if (!box || !page.ready) return
    const { heights, index, keys } = layout
    if (target) {
      const at = index.get(target.key)
      if (at !== undefined) {
        const rowTop = heights.top(at)
        const y =
          target.where === 'centre' ? rowTop - room / 2 + heights.heightOf(at) / 2 : rowTop - Math.min(120, room * 0.25)
        box.scrollTop = Math.max(0, y)
        stuck = atBottom(box)
        pin.at = stuck ? box.scrollTop : Number.POSITIVE_INFINITY
        anchor = { key: target.key, offset: rowTop - box.scrollTop }
        target = null
      }
    } else if (stuck) {
      if (!gliding) {
        box.scrollTop = box.scrollHeight
        pin.at = box.scrollTop
        pin.when = performance.now()
      }
    } else {
      const y = anchored(heights, keys, anchor)
      if (y !== null && Math.abs(y - box.scrollTop) >= 1) box.scrollTop = y
    }
    top = box.scrollTop
  }
  function settleAfter(_measured: number, held: { items: readonly Item[] }) {
    untrack(() => {
      if (held.items !== shownItems && ownSent(shownItems, held.items, page.me)) {
        stuck = true
        target = null
        lit = null
      }
      shownItems = held.items
      settle()
    })
  }
  $effect(() => settleAfter(version, layout))
  let opened = false
  $effect(() => {
    if (!page.ready || opened) return
    opened = true
    untrack(() => {
      arrivedAfter = page.entry?.lastSeq ?? 0
      if (layout.index.has('new')) {
        target = { key: 'new', where: 'line' }
        stuck = false
      }
      settle()
    })
  })
  $effect(() => {
    const id = page.flashed
    if (!id) return
    untrack(() => {
      target = { key: id, where: 'centre' }
      settle()
    })
    const done = setTimeout(() => (page.flashed = null), 1400)
    return () => clearTimeout(done)
  })
  $effect(() => {
    const id = page.editing && !page.editing.replies ? page.editing.id : null
    if (!id) return
    untrack(() => {
      const at = layout.index.get(id)
      if (at === undefined) return
      const rowTop = layout.heights.top(at)
      if (rowTop >= top && rowTop + layout.heights.heightOf(at) <= top + room) return
      target = { key: id, where: 'centre' }
      settle()
    })
  })
  function onscroll() {
    const box = scroller
    if (!box) return
    top = box.scrollTop
    if (gliding) {
      if (!atBottom(box)) return
      endGlide()
    }
    const bottom = atBottom(box)
    stuck = staysStuck(box, { ...pin, stuck })
    pin.at = bottom ? box.scrollTop : stuck ? pin.at : Number.POSITIVE_INFINITY
    hovered = null
    if (stuck && !bottom) {
      settle()
      return
    }
    anchor = anchorAt(layout.heights, layout.keys, top)
  }
  $effect(() => {
    const { from, to } = span
    const count = layout.items.length
    if (!page.ready) return
    untrack(() => {
      if (from < NEAR && page.before) void page.older()
      if (to > count - NEAR && page.after) void page.newer()
    })
  })
  function readOnScreen() {
    if (typeof document === 'undefined' || document.hidden || !document.hasFocus()) return
    const last = layout.heights.at(top + room - 8)
    for (let at = Math.min(last, layout.items.length - 1); at >= 0; at--) {
      const item = layout.items[at]
      if (item?.kind === 'message' && !item.pending) {
        if (!page.after || at < layout.items.length - 1) page.seen(item.message.seq)
        return
      }
    }
  }
  function readAfter(_shown: unknown, _held: unknown) {
    untrack(readOnScreen)
  }
  $effect(() => readAfter(span, layout))
  const newAt = $derived(layout.index.get('new'))
  const newAbove = $derived(lineAbove(version, top))
  const unreadBelow = $derived(unreadUnder(version, top, stuck))
  function lineAbove(_measured: number, at: number): boolean {
    return newAt !== undefined && layout.heights.top(newAt) < at - 8
  }
  function unreadUnder(_measured: number, at: number, bottom: boolean): number {
    if (bottom) return 0
    const last = layout.heights.at(at + room)
    let count = 0
    for (let row = last + 1; row < layout.items.length; row++) {
      const item = layout.items[row]
      if (item?.kind === 'message' && item.message.seq > (page.entry?.readSeq ?? 0)) count += 1
    }
    return count
  }
  export function toNew(): void {
    if (newAt === undefined) return
    target = { key: 'new', where: 'line' }
    settle()
  }
  function felt() {
    pin.felt = performance.now()
  }
  function endGlide() {
    gliding = false
    clearTimeout(glideEnds)
  }
  export async function toBottom(smooth = false): Promise<void> {
    const box = scroller
    const left = box ? box.scrollHeight - box.clientHeight - box.scrollTop : 0
    if (page.after) await page.bottom()
    stuck = true
    lit = null
    if (smooth && box && !page.after && !stillness() && glides(left, room)) {
      gliding = true
      clearTimeout(glideEnds)
      glideEnds = setTimeout(() => {
        endGlide()
        settle()
      }, 700)
      box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' })
      return
    }
    endGlide()
    settle()
  }
  export function focusRows(): void {
    const last = [...layout.items].reverse().find((item) => item.kind === 'message')
    lit = last?.key ?? null
    scroller?.focus()
  }
  const messages = $derived(layout.items.flatMap((item) => (item.kind === 'message' ? [item.message] : [])))
  const litMessage = $derived(messages.find((one) => one.id === lit) ?? null)
  function step(by: number) {
    const at = messages.findIndex((one) => one.id === lit)
    const next = messages[Math.min(messages.length - 1, Math.max(0, (at === -1 ? messages.length : at) + by))]
    if (!next) return
    lit = next.id
    target = { key: next.id, where: 'centre' }
    const row = layout.index.get(next.id)
    if (row !== undefined) {
      const rowTop = layout.heights.top(row)
      if (rowTop >= top && rowTop + layout.heights.heightOf(row) <= top + room) target = null
    }
    if (target) settle()
  }
  function onKey(event: KeyboardEvent) {
    if (event.target !== scroller || event.altKey || event.ctrlKey || event.metaKey) return
    const one = litMessage
    const act = (run: () => void) => {
      event.preventDefault()
      run()
    }
    switch (event.key) {
      case 'ArrowUp':
        return act(() => step(-1))
      case 'ArrowDown':
        return act(() => step(1))
      case 'Escape':
        return act(() => {
          void toBottom()
          oncompose()
        })
    }
    if (!one || one.deleted) return
    const mine = one.author === page.me
    switch (event.key.toLowerCase()) {
      case 'r':
        return canPost ? act(() => onreply(one)) : undefined
      case 'q':
        return canPost ? act(() => onquote(one)) : undefined
      case 'e':
        return mine ? act(() => onedit(one)) : undefined
      case 'p':
        return act(() => page.pin(one))
      case 's':
        return act(() => page.save(one))
      case 't':
        return act(() => page.addAsTask(one))
      case 'delete':
      case 'backspace':
        return mine ? act(() => page.remove(one.id)) : undefined
      case '+':
        return canPost
          ? act(() => {
              const row = content?.querySelector(`[data-message="${one.id}"]`)
              if (row instanceof HTMLElement) onpicker(one, row)
            })
          : undefined
    }
  }
  function showMenu(event: MouseEvent, message: Message) {
    if (viewport.touch) {
      event.preventDefault()
      if (!message.deleted) held = message
      return
    }
    menu.show(
      event,
      messageMenu(page, message, role, {
        reply: () => onreply(message),
        quote: () => onquote(message),
        edit: () => onedit(message),
        forward: () => void forward(page, message),
      }),
    )
  }
  function pointing(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return
    const row = (event.target as Element | null)?.closest('[data-message]')
    if (!(row instanceof HTMLElement) || !content) return
    const id = row.dataset.message
    if (!id || hovered?.id === id) return
    const message = messages.find((one) => one.id === id)
    if (
      !message ||
      message.deleted ||
      page.editing?.id === id ||
      layout.items.some((one) => one.key === id && one.kind === 'message' && one.pending)
    ) {
      hovered = null
      return
    }
    const slot = row.parentElement
    hovered = { id, top: (slot?.offsetTop ?? 0) + (row.classList.contains('head') ? 12 : 2) }
  }
  const hoveredMessage = $derived(hovered ? messages.find((one) => one.id === hovered?.id) : null)
  let held = $state.raw<Message | null>(null)
  let swiping = $state.raw<Swiping | null>(null)
  const heldRows = $derived.by(() => {
    const one = held
    return one
      ? messageMenu(
          page,
          one,
          role,
          {
            reply: () => onreply(one),
            quote: () => onquote(one),
            edit: () => onedit(one),
            forward: () => void forward(page, one),
          },
          true,
        )
      : []
  })
  function longPressed(event: MouseEvent) {
    const row = (event.target as Element | null)?.closest('[data-message]')
    const id = row instanceof HTMLElement ? row.dataset.message : undefined
    const message = messages.find((one) => one.id === id)
    if (message) showMenu(event, message)
  }
  function moreReactions() {
    const message = held
    held = null
    const row = message ? content?.querySelector(`[data-message="${message.id}"]`) : null
    if (message && row instanceof HTMLElement) onpicker(message, row)
  }
  function swipedTo(id: string) {
    const message = messages.find((one) => one.id === id)
    if (message && canPost && !message.deleted) onreply(message)
  }
</script>

<svelte:window onfocus={readOnScreen} />

<div class="timeline">
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="scroller orden-scrolls"
    data-own-scroll
    bind:this={scroller}
    bind:clientHeight={room}
    bind:clientWidth={width}
    {onscroll}
    onkeydown={(event) => {
      felt()
      onKey(event)
    }}
    onpointerdown={felt}
    onpointermove={pointing}
    onpointerleave={() => (hovered = null)}
    onwheel={() => {
      felt()
      if (gliding) endGlide()
    }}
    ontouchstart={() => {
      felt()
      if (gliding) endGlide()
    }}
    ontouchmove={felt}
    use:longPress={longPressed}
    role="log"
    aria-live="polite"
    aria-label={page.entry?.name ?? ''}
    tabindex="0"
  >
    <div
      class="content"
      bind:this={content}
      style:--readable="{READABLE}px"
      use:swipeReply={{ moved: (now) => (swiping = now), reply: swipedTo }}
    >
      {#if swiping}
        <span
          class="swipe"
          class:far={swiping.far >= 1}
          style:top="{swiping.top}px"
          style:opacity={Math.max(0.3, swiping.far)}
          aria-hidden="true"><Glyph name="reply" /></span
        >
      {/if}
      <div style:height="{span.above}px"></div>
      {#each layout.items.slice(span.from, span.to) as item (item.key)}
        <div class="slot" use:measure={item.key}>
          {#if item.kind === 'day'}
            <div class="day" role="separator"><span>{dayLine(item.at)}</span></div>
          {:else if item.kind === 'new'}
            <div class="new" role="separator">
              {#if item.at !== null}<span class="date">{dayLine(item.at)}</span>{/if}
              <span class="end"><span class="tag">New</span></span>
            </div>
          {:else}
            <MessageRow
              message={item.message}
              head={item.head}
              pending={item.pending}
              {page}
              {space}
              {column}
              lit={lit === item.key}
              flashed={page.flashed === item.key}
              {arrivedAfter}
              {canPost}
              {onreply}
              onreact={onpicker}
              onmenu={showMenu}
              {onfiles}
            />
          {/if}
        </div>
      {/each}
      <div style:height="{span.below}px"></div>
      {#if hoveredMessage && hovered}
        <HoverBar
          message={hoveredMessage}
          top={hovered.top}
          {canPost}
          onreact={(emoji: string) => page.react(hoveredMessage, emoji)}
          onpicker={(from: HTMLElement) => onpicker(hoveredMessage, from)}
          onreply={() => onreply(hoveredMessage)}
          onforward={() => void forward(page, hoveredMessage)}
          onmenu={(event: MouseEvent) => showMenu(event, hoveredMessage)}
        />
      {/if}
    </div>
  </div>

  <MessageSheet
    {page}
    message={held}
    rows={heldRows}
    canReact={canPost}
    onmore={moreReactions}
    onclose={() => (held = null)}
  />
  {#if newAbove}
    <button
      type="button"
      class="jump above orden-pill is-pressable"
      onclick={toNew}
      transition:fade={{ duration: dur(130) }}
    >
      <Glyph name="up" />
      <span>New messages</span>
    </button>
  {/if}
  {#if !stuck && (unreadBelow > 0 || page.after)}
    <button
      type="button"
      class="jump below orden-pill is-pressable"
      class:fresh={unreadBelow > 0}
      aria-label="New messages"
      onclick={() => void toBottom(true)}
      transition:fade={{ duration: dur(130) }}
    >
      <Glyph name="down" />
      {#if unreadBelow > 0}<span>{localNumber(unreadBelow)}</span>{/if}
    </button>
  {/if}
</div>

<style>
  .swipe {
    position: absolute;
    inset-inline-start: var(--space-2);
    z-index: var(--z-raised);
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    margin-top: -16px;
    border-radius: 50%;
    background: var(--surface-2);
    color: var(--muted-strong);
    pointer-events: none;
  }
  .swipe.far {
    background: var(--accent);
    color: var(--accent-ink);
  }
  .timeline {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
  }
  .scroller {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-anchor: none;
  }
  .content {
    position: relative;
    touch-action: pan-y;
    padding-bottom: var(--space-2);
  }
  .day,
  .new {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4) var(--space-1);
    color: var(--muted);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
  }
  .day span,
  .date {
    font-variant-numeric: tabular-nums;
  }
  .day::before,
  .day::after,
  .new:has(.date)::before,
  .end::before {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--rule, var(--line));
  }
  .new {
    --rule: var(--danger);
    padding-inline: 0;
  }
  .new:not(:has(.date)) {
    padding-top: var(--space-1);
  }
  .end {
    flex: 1;
    display: flex;
    align-items: center;
  }
  .tag {
    margin-inline-end: var(--space-2);
    padding: 0 var(--space-1);
    border-radius: var(--radius-sm);
    background: var(--danger);
    color: var(--bg);
    line-height: 16px;
  }
  .jump {
    --glyph-size: 14px;
    position: absolute;
    left: 50%;
    translate: -50% 0;
  }
  .jump.above {
    top: var(--space-2);
  }
  .jump.below {
    bottom: var(--space-3);
  }
  .jump.fresh {
    border-color: transparent;
    background: var(--accent);
    color: var(--accent-ink);
  }
</style>
