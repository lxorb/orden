<script lang="ts">
  import type { Message } from '@orden/chats'
  import { dur, fade } from '../../../platform/src/api'
  import { Glyph } from '../../../chat-kit/src/api'
  import type { ChatPage } from './chat.svelte'
  import { forward } from './forward'
  import { quickReactions } from './quick-reactions.svelte'
  import { boxOf, tip } from './tips.svelte'

  const {
    page,
    message,
    top,
    onmenu,
  }: { page: ChatPage; message: Message; top: number; onmenu: (event: MouseEvent, message: Message) => void } = $props()
  const quick = $derived(quickReactions.first(3))
</script>

<div
  class="bar orden-layer"
  style:top="{top}px"
  role="toolbar"
  aria-label={message.body.slice(0, 40)}
  transition:fade={{ duration: dur(100) }}
>
  {#if page.canPost}
    {#each quick as emoji (emoji)}
      <button
        type="button"
        class="one emoji"
        aria-label={`React with ${emoji}`}
        use:tip={() => `React with ${emoji}`}
        onclick={() => page.react(message, emoji)}>{emoji}</button
      >
    {/each}
    <button
      type="button"
      class="one"
      aria-label="Add reaction"
      use:tip={() => 'Add reaction'}
      onclick={(event) => page.pickReaction(message, boxOf(event.currentTarget))}><Glyph name="react" /></button
    >
    <button type="button" class="one" aria-label="Reply" use:tip={() => 'Reply'} onclick={() => page.reply(message.id)}
      ><Glyph name="reply" /></button
    >
  {/if}
  <button
    type="button"
    class="one"
    aria-label="Forward"
    use:tip={() => 'Forward'}
    onclick={() => void forward(page, message)}><Glyph name="forward" /></button
  >
  <button type="button" class="one" aria-label="More" use:tip={() => 'More'} onclick={(event) => onmenu(event, message)}
    ><Glyph name="more" /></button
  >
</div>

<style>
  .bar {
    position: absolute;
    right: var(--space-3);
    z-index: var(--z-lifted);
    display: flex;
    gap: 1px;
    padding: 2px;
    translate: 0 -55%;
  }
  .one {
    --glyph-size: 16px;
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: none;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--muted-strong);
    cursor: default;
    transition:
      background var(--dur-fast) var(--ease-out),
      transform var(--dur-fast) var(--ease-spring);
  }
  @media (hover: hover) {
    .one:hover {
      background: var(--surface-hover);
      color: var(--text-strong);
    }
    .emoji:hover {
      transform: scale(1.15);
    }
  }
  .one:active {
    transform: scale(0.92);
  }
  .emoji {
    font-size: 16px;
    line-height: 1;
  }
</style>
