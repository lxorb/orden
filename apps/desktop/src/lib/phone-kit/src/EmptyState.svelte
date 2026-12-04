<script lang="ts">
  import type { Snippet } from 'svelte'
  import { Mascot, type Mood } from '../../mascot/src/api'

  const {
    mood,
    words,
    hint = '',
    children,
  }: { mood: Mood; words: string; hint?: string; children?: Snippet } = $props()
</script>

<div class="empty" data-phone-empty>
  <Mascot {mood} size={56} />
  <p class="words">{words}</p>
  {#if hint}<p class="hint">{hint}</p>{/if}
  {@render children?.()}
</div>

<style>
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-6) var(--space-5);
    text-align: center;
    animation: empty-in var(--dur-base) var(--ease-out) both;
  }
  .empty > :global(.mascot) {
    margin-bottom: var(--space-3);
  }
  .words,
  .hint {
    max-width: 34ch;
    margin: 0;
    overflow-wrap: anywhere;
  }
  .words {
    color: var(--text-strong);
    font-size: var(--text-row);
    font-weight: var(--weight-strong);
  }
  .hint {
    color: var(--muted);
    font-size: var(--text-base);
  }
  @keyframes empty-in {
    from {
      opacity: 0;
    }
  }
</style>
