<script lang="ts">
  import { cubicOut } from 'svelte/easing'
  import { dur, fly } from '../../platform/src/api'
  import { layer } from '../../ui-kit/src/api'
  import type { Asking } from './acting.svelte'
  import type { Way } from './shells.svelte'

  const { asking, focused, onanswer }: { asking: Asking; focused: boolean; onanswer: (way: Way | null) => void } =
    $props()
  $effect(() => layer('outside', focused, () => onanswer(null), undefined, null))
  const choices = $derived.by(() => {
    const terminal = ['shell', 'Terminal', asking.says] as const
    const orden = ['app', 'Orden', asking.label] as const
    return asking.initial === 'shell' ? [terminal, orden] : [orden, terminal]
  })
  const first = (node: HTMLElement) => node.focus()
</script>

<div
  class="orden-layer ask"
  role="dialog"
  aria-label={asking.key}
  tabindex="-1"
  transition:fly={{ y: 8, duration: dur(150), easing: cubicOut }}
>
  <span class="key">{asking.key}</span>
  {#each choices as [way, who, does], at (way)}
    <button
      type="button"
      class="orden-chip"
      class:is-on={at === 0}
      title={does}
      {@attach at === 0 && first}
      onclick={() => onanswer(way)}>{who}</button
    >
  {/each}
</div>

<style>
  .ask {
    position: absolute;
    inset-inline-end: var(--space-4);
    bottom: var(--space-4);
    z-index: var(--z-raised);
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2);
  }
  .key {
    padding-inline: var(--space-2);
    color: var(--text-strong);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
  }
</style>
