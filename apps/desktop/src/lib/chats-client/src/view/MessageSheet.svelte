<script lang="ts">
  import type { Message } from '@orden/chats'
  import { emojiRecent } from '../../../emoji/src/api'
  import type { Box } from '../../../chat-kit/src/api'
  import { BottomSheet, SheetRows } from '../../../ui-controls/src/api'
  import { boxOf, DIVIDER, menu, type MenuItem, trim, viewport } from '../../../ui-kit/src/api'
  import { firstLine } from './body'
  import type { ChatPage } from './chat.svelte'
  import { messageMenu, TILED } from './message-menu'
  import { quickReactions } from './quick-reactions.svelte'

  const { page, answer }: { page: ChatPage; answer?: () => void } = $props()
  let held = $state.raw<{ message: Message; at: Box } | null>(null)
  const message = $derived(held?.message ?? null)
  const rows = $derived(message ? messageMenu(page, message, { answer, touch: true }) : [])
  let pointed = $state<string | null>(null)
  let asked = $state.raw<{ id: string; menu: number } | null>(null)
  export function point(event: PointerEvent): void {
    if (event.pointerType !== 'mouse' || viewport.touch) return
    const row = event.type === 'pointerleave' ? null : (event.target as Element).closest('[data-message]')
    pointed = row?.getAttribute('data-message') ?? null
  }
  export function acting(): string | null {
    if (message) return message.id
    if (menu.open && menu.which === asked?.menu) return asked.id
    return page.picking?.message ?? pointed
  }
  export function show(event: MouseEvent, message: Message): void {
    if (!viewport.touch) {
      asked = { id: message.id, menu: menu.show('chat', event, messageMenu(page, message, { answer })) }
      return
    }
    event.preventDefault()
    if (!message.deleted) held = { message, at: boxOf(event.currentTarget as Element) }
  }
  const close = () => (held = null)
  const QUICK_SHOWN = 5
  let across = $state(0)
  const fits = $derived(across ? Math.max(3, Math.floor((across + 8) / 56) - 1) : QUICK_SHOWN)
  const quick = $derived(quickReactions.first(Math.min(QUICK_SHOWN, fits)))
  const tiles = $derived(rows.filter((row): row is MenuItem => row !== DIVIDER && TILED.includes(row.label)))
  const shown = $derived(trim(rows.filter((row) => row === DIVIDER || !TILED.includes(row.label))))
  function picked(row: MenuItem) {
    close()
    if (row.more)
      void row.more().then((next) => menu.show('chat', new MouseEvent('contextmenu'), next, { title: row.label }))
    else row.run()
  }
  const reacted = (emoji: string) => !!message && !!page.me && (message.reactions[emoji] ?? []).includes(page.me)
  function react(emoji: string) {
    if (!message) return
    emojiRecent.add(emoji)
    page.react(message, emoji)
    close()
  }
  function more() {
    if (held) page.pickReaction(held.message, held.at)
    close()
  }
</script>

<BottomSheet source="chat" open={message !== null} label="Message" onclose={close}>
  {#if message}
    <p class="said">
      <strong>{page.nameOf(message.author)}</strong>
      <span class="orden-one-line">{firstLine(message.body)}</span>
    </p>
    {#if page.canPost}
      <div class="quick" role="group" aria-label="React" data-message-reactions bind:clientWidth={across}>
        {#each quick as emoji (emoji)}
          <button
            type="button"
            class="orden-press emoji"
            class:on={reacted(emoji)}
            aria-label={emoji}
            aria-pressed={reacted(emoji)}
            onclick={() => react(emoji)}>{emoji}</button
          >
        {/each}
        <button
          type="button"
          class="orden-press emoji more"
          aria-label="More reactions"
          data-message-more
          onclick={more}>+</button
        >
      </div>
    {/if}
    <div data-message-sheet>
      <div class="tiles" role="menu" aria-label="Message actions">
        {#each tiles as tile (tile.label)}
          <button type="button" class="orden-press tile" role="menuitem" onclick={() => picked(tile)}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              {#each 'icon' in tile ? tile.icon : [] as [tag, attrs], index (index)}
                <svelte:element this={tag} {...attrs} />
              {/each}
            </svg>
            <span>{tile.label}</span>
          </button>
        {/each}
      </div>
      <SheetRows items={shown} onpick={picked} />
    </div>
  {/if}
</BottomSheet>

<style>
  .said {
    display: flex;
    gap: var(--space-2);
    margin: 0 0 var(--space-3);
    color: var(--muted-strong);
  }
  .said strong {
    flex: none;
    color: var(--text);
  }
  .said span {
    min-width: 0;
  }
  .quick {
    display: flex;
    gap: var(--space-2);
    margin-bottom: var(--space-3);
  }
  .emoji {
    display: grid;
    flex: 1 0 var(--touch-target);
    place-items: center;
    height: var(--touch-target);
    padding: 0;
    border: 1px solid var(--line);
    border-radius: calc(var(--touch-target) / 2);
    background: var(--bg);
    color: var(--text);
    font-size: 1.375rem;
  }
  .emoji.on {
    border-color: var(--accent);
    background: var(--accent-soft);
  }
  .emoji.more {
    color: var(--muted-strong);
  }
  .tiles {
    display: grid;
    grid-auto-columns: minmax(0, 1fr);
    grid-auto-flow: column;
    gap: var(--space-2);
    margin-bottom: var(--space-2);
  }
  .tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
    min-height: calc(var(--touch-row) + var(--space-2));
    padding: var(--space-1);
    border: none;
    border-radius: var(--radius-row);
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
    font-size: var(--text-sm);
    text-align: center;
    overflow-wrap: anywhere;
    -webkit-tap-highlight-color: transparent;
  }
  .tile svg {
    width: var(--touch-mark);
    height: var(--touch-mark);
    flex: none;
    fill: none;
    stroke: var(--muted-strong);
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
