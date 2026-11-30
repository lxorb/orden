<script lang="ts">
  import type { Message } from '@orden/chats'
  import { emojiRecent } from '../../../emoji/src/api'
  import { BottomSheet } from '../../../ui-controls/src/api'
  import { DIVIDER, type MenuEntry, trim } from '../../../ui-kit/src/api'
  import { firstLine } from './body'
  import type { ChatPage } from './chat.svelte'
  import { nameOf } from './people'
  import { quickReactions } from './quick-reactions.svelte'

  const {
    page,
    message,
    rows,
    canReact,
    onmore,
    onclose,
  }: {
    page: ChatPage
    message: Message | null
    rows: MenuEntry[]
    canReact: boolean
    onmore: () => void
    onclose: () => void
  } = $props()
  const QUICK = ['👍', '❤️', '😂', '🎉', '🙏']
  const QUICK_SHOWN = 5
  const quick = $derived([...new Set([...quickReactions.first(QUICK_SHOWN), ...QUICK])].slice(0, QUICK_SHOWN))
  const shown = $derived(trim(rows))
  const reacted = (emoji: string) => !!message && !!page.me && (message.reactions[emoji] ?? []).includes(page.me)
  function react(emoji: string) {
    if (!message) return
    emojiRecent.add(emoji)
    page.react(message, emoji)
    onclose()
  }
</script>

<BottomSheet open={message !== null} label="Message" {onclose}>
  {#if message}
    <p class="said">
      <strong>{nameOf(message.author, page.members, page.entry?.space ?? null)}</strong>
      <span>{firstLine(message.body)}</span>
    </p>
    {#if canReact}
      <div class="quick" role="group" aria-label="React" data-message-reactions>
        {#each quick as emoji (emoji)}
          <button
            type="button"
            class="emoji"
            class:on={reacted(emoji)}
            aria-label={emoji}
            aria-pressed={reacted(emoji)}
            onclick={() => react(emoji)}>{emoji}</button
          >
        {/each}
        <button type="button" class="emoji more" aria-label="More reactions" data-message-more onclick={onmore}
          >+</button
        >
      </div>
    {/if}
    <div class="rows" role="menu" data-sheet-menu data-message-sheet>
      {#each shown as row, at (at)}
        {#if row === DIVIDER}
          <hr />
        {:else}
          <button
            type="button"
            class="orden-row row"
            class:is-danger={row.danger}
            role={row.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={row.checked}
            onclick={() => {
              onclose()
              row.run()
            }}
          >
            <span class="label">{row.label}</span>
            {#if row.checked}<span class="tick" aria-hidden="true">✓</span>{/if}
          </button>
        {/if}
      {/each}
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
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .quick {
    display: flex;
    flex-wrap: wrap;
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
  .rows {
    display: flex;
    flex-direction: column;
  }
  .row {
    min-height: var(--touch-target);
    justify-content: space-between;
    text-align: start;
  }
  .row:global(.is-danger) {
    color: var(--danger);
  }
  .label {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  hr {
    width: 100%;
    margin: var(--space-1) 0;
    border: none;
    border-top: 1px solid var(--line);
  }
</style>
