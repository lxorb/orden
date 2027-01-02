<script lang="ts">
  import type { Message } from '@orden/chats'
  import { boxOf } from '../../../ui-kit/src/api'
  import { Glyph } from '../../../chat-kit/src/api'
  import type { ChatPage } from './chat.svelte'
  import { forward } from './forward'
  import { quickReactions } from './quick-reactions.svelte'
  import { tip } from './tips.svelte'

  const {
    page,
    message,
    inside,
    onmenu,
  }: {
    page: ChatPage
    message: Message
    inside: boolean
    onmenu: (event: MouseEvent, message: Message) => void
  } = $props()
  const quick = $derived(quickReactions.first(3))
</script>

<div class="bar orden-layer" class:inside role="toolbar" aria-label={message.body.slice(0, 40)}>
  {#if page.canPost}
    {#each quick as emoji (emoji)}
      <button
        type="button"
        class="orden-glyph one emoji"
        aria-label={`React with ${emoji}`}
        use:tip={() => `React with ${emoji}`}
        onclick={() => page.react(message, emoji)}>{emoji}</button
      >
    {/each}
    <button
      type="button"
      class="orden-glyph one"
      aria-label="Add reaction"
      use:tip={() => 'Add reaction'}
      onclick={(event) => page.pickReaction(message, boxOf(event.currentTarget))}><Glyph name="react" /></button
    >
    <button
      type="button"
      class="orden-glyph one"
      aria-label="Reply"
      use:tip={() => 'Reply'}
      onclick={() => page.reply(message.id)}><Glyph name="reply" /></button
    >
  {/if}
  <button
    type="button"
    class="orden-glyph one"
    aria-label="Forward"
    use:tip={() => 'Forward'}
    onclick={() => void forward(page, message)}><Glyph name="forward" /></button
  >
  <button
    type="button"
    class="orden-glyph one"
    aria-label="More"
    use:tip={() => 'More'}
    onclick={(event) => onmenu(event, message)}><Glyph name="more" /></button
  >
</div>

<style>
  .bar {
    position: absolute;
    top: 0;
    right: var(--space-3);
    z-index: var(--z-lifted);
    display: flex;
    gap: 1px;
    padding: var(--space-half);
    translate: 0 -50%;
    -webkit-user-select: none;
    user-select: none;
  }
  .bar.inside {
    top: var(--space-half);
    translate: none;
  }
  .one {
    --glyph-size: 16px;
    border-radius: var(--radius-sm);
    color: var(--muted-strong);
  }
  .emoji {
    font-size: 16px;
    line-height: 1;
  }
</style>
