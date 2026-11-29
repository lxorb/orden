<script lang="ts">
  import { cubicOut } from 'svelte/easing'
  import { dur, fly } from '../../platform/src/api'
  import type { Asking } from './sessions.svelte'
  import type { Way } from './shells.svelte'

  const { asking, onanswer }: { asking: Asking; onanswer: (way: Way | null) => void } = $props()
  const terminal = ['shell', 'Terminal'] as const
  const orden = ['app', 'Orden'] as const
  const choices = $derived(
    (asking.initial === 'shell' ? [terminal, orden] : [orden, terminal]).map(
      ([way, who]) => [way, who, way === 'shell' ? asking.says : asking.label] as const,
    ),
  )
  const first = (node: HTMLElement) => node.focus()
</script>

<div
  class="ask"
  role="dialog"
  aria-label="{asking.key} is a key for both"
  tabindex="-1"
  transition:fly={{ y: 8, duration: dur(150), easing: cubicOut }}
  onkeydown={(event) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    onanswer(null)
  }}
>
  <p class="title"><span class="key">{asking.key}</span> is a key for both</p>
  <div class="choices">
    {#each choices as [way, who, does], at (way)}
      <button type="button" class:primary={at === 0} {@attach at === 0 && first} onclick={() => onanswer(way)}
        >{who}<small>{does}</small></button
      >
    {/each}
  </div>
  <p class="foot">Asked once. Change it later in Settings, Terminal. Esc cancels.</p>
</div>

<style>
  .ask {
    position: absolute;
    inset-inline-end: var(--space-4);
    bottom: var(--space-4);
    z-index: var(--z-raised);
    width: min(26rem, calc(100% - 2 * var(--space-4)));
    padding: var(--space-4);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-lg);
    background: var(--surface);
    box-shadow: var(--shadow-md);
    font-family: var(--font-ui);
  }
  .title {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin: 0 0 var(--space-3);
    color: var(--text-strong);
    font-weight: var(--weight-strong);
  }
  .key {
    padding: 2px 8px;
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
  }
  .choices {
    display: flex;
    gap: var(--space-2);
  }
  .choices button {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--line-strong);
    border-radius: var(--radius-md);
    background: var(--surface-2);
    color: var(--text-strong);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    cursor: default;
  }
  .choices small {
    color: var(--muted);
    font-size: var(--text-xs);
    font-weight: inherit;
  }
  .choices .primary {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--accent-ink);
  }
  .choices .primary small {
    color: inherit;
    opacity: 0.85;
  }
  .foot {
    margin: var(--space-3) 0 0;
    color: var(--muted);
    font-size: var(--text-xs);
  }
</style>
