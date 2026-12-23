<script lang="ts">
  import { Mascot, type Mood } from '../../../mascot/src/api'
  import { EmptyState } from '../../../phone-kit/src/api'

  const { roomy, mood, words, hint = '' }: { roomy: boolean; mood: Mood; words: string; hint?: string } = $props()
</script>

{#if roomy}
  <EmptyState {mood} {words} {hint} />
{:else}
  <div class="none">
    <Mascot {mood} size={32} />
    <p>{words}</p>
  </div>
{/if}

<style>
  .none {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-5);
    animation: fade-in var(--dur-base) var(--ease-out) both;
  }
  .none p {
    margin: 0 var(--row-pad);
    color: var(--muted);
    font-size: var(--text-row);
    text-align: center;
  }
</style>
