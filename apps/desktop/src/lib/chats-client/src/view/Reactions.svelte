<script lang="ts">
  import type { Message } from '@orden/chats'
  import { flip } from 'svelte/animate'
  import { backOut, cubicOut } from 'svelte/easing'
  import { dur, fly, scale, slide, localNumber } from '../../../platform/src/api'
  import type { ChatPage } from './chat.svelte'
  import { Glyph } from '../../../chat-kit/src/api'
  import { nameOf } from './people'
  import { tip } from './tips.svelte'

  const {
    message,
    page,
    space,
    canReact,
    onmore,
  }: {
    message: Message
    page: ChatPage
    space: string | null
    canReact: boolean
    onmore: (from: HTMLElement) => void
  } = $props()
  const list = $derived(Object.entries(message.reactions).filter(([, who]) => who.length))
  const named = (who: readonly Message['author'][]) => who.map((one) => nameOf(one, page.members, space)).join(', ')
  function grow(node: Element) {
    const duration = dur(180)
    const shown = slide(node, { duration, easing: cubicOut })
    if (duration === 0 || !shown.css) return shown
    const drawn = shown.css
    return {
      ...shown,
      css: (t: number, u: number) => `${drawn(t, u)};transform:scale(${0.6 + 0.4 * t});transform-origin:0 50%`,
    }
  }
</script>

{#if list.length}
  <div class="reactions" transition:grow>
    {#each list as [emoji, who] (emoji)}
      <button
        type="button"
        class="reaction orden-chip is-filled"
        class:is-on={page.me !== null && who.includes(page.me)}
        disabled={!canReact}
        aria-pressed={page.me !== null && who.includes(page.me)}
        aria-label={`${emoji} ${named(who)}`}
        use:tip={() => named(who)}
        onclick={() => page.react(message, emoji)}
        in:scale={{ start: 0.5, duration: dur(220), easing: backOut }}
        out:scale={{ start: 0.5, duration: dur(140), easing: cubicOut }}
        animate:flip={{ duration: dur(180), easing: cubicOut }}
      >
        <span class="emoji">{emoji}</span>
        <span class="counter">
          {#key who.length}
            <span
              class="count"
              in:fly={{ y: 10, duration: dur(180), easing: cubicOut }}
              out:fly={{ y: -10, duration: dur(180), easing: cubicOut }}>{localNumber(who.length)}</span
            >
          {/key}
        </span>
      </button>
    {/each}
    {#if canReact}
      <button
        type="button"
        class="reaction more orden-chip is-filled"
        aria-label="Add reaction"
        use:tip={() => 'Add reaction'}
        onclick={(event) => onmore(event.currentTarget)}><Glyph name="react" /></button
      >
    {/if}
  </div>
{/if}

<style>
  .reactions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    margin-top: var(--space-1);
  }
  .reaction {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    font-variant-numeric: tabular-nums;
  }
  .emoji {
    font-size: 16px;
    line-height: 1;
  }
  .counter {
    display: inline-grid;
    overflow: hidden;
  }
  .count {
    grid-area: 1 / 1;
    min-width: 1ch;
    text-align: center;
  }
  .more {
    --glyph-size: 15px;
    opacity: 0;
    transition:
      opacity var(--dur-fast) var(--ease-out),
      color var(--dur-fast) var(--ease-out);
  }
  :global([data-touch]) .reaction {
    justify-content: center;
    min-width: var(--touch-target);
    min-height: 0;
    height: var(--touch-target);
    border: solid transparent;
    border-width: 10px 2px;
    background-clip: padding-box;
  }
  :global(.message:hover) .more,
  :global(.message:focus-within) .more,
  :global([data-touch]) .more {
    opacity: 1;
  }
</style>
